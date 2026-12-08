-- Resume attachments (2026-12-08). OUTREACHOS_MASTER_BLUEPRINT 11.2 and 11.3,
-- JOB_HUNT_SYSTEM section 9, CONTRACT sections 4, 6 and 7.
--
-- The owner attaches one PDF to a message on the sender's review page. The bytes live
-- here, readable only by the sender's own login. The message keeps the file's name,
-- size and SHA-256, which are part of the content hash, so an approval covers the file.
-- Adding, replacing or removing the file changes the hash and withdraws the approval.
-- A message without a file keeps exactly the hash it had, so existing approvals stay valid.
SET search_path = sender;

-- ---------------------------------------------------------------- stored files
CREATE TABLE message_attachment (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id     uuid NOT NULL REFERENCES message (id),
  filename       text NOT NULL,
  content_type   text NOT NULL DEFAULT 'application/pdf',
  size_bytes     integer NOT NULL,
  content_sha256 text NOT NULL,
  content        bytea NOT NULL,
  added_by       text NOT NULL,
  added_at       timestamptz NOT NULL DEFAULT now(),
  -- The same pattern as SAFE_PDF_NAME in src/core/attachment.ts: nothing that can break a header.
  CONSTRAINT message_attachment_safe_name
    CHECK (filename ~ '^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,95}\.[Pp][Dd][Ff]$' AND strpos(filename, '..') = 0),
  CONSTRAINT message_attachment_pdf_type CHECK (content_type = 'application/pdf'),
  -- 2 MiB, MAX_ATTACHMENT_BYTES in src/core/attachment.ts.
  CONSTRAINT message_attachment_size_limit CHECK (size_bytes BETWEEN 1 AND 2097152),
  CONSTRAINT message_attachment_size_matches CHECK (octet_length(content) = size_bytes),
  CONSTRAINT message_attachment_sha256_format CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  -- The stored hash always describes the stored bytes.
  CONSTRAINT message_attachment_hash_matches CHECK (encode(sha256(content), 'hex') = content_sha256),
  -- Starts with "%PDF-".
  CONSTRAINT message_attachment_is_pdf CHECK (substring(content FROM 1 FOR 5) = '\x255044462d'::bytea),
  -- Target of the message's composite reference below.
  CONSTRAINT message_attachment_identity UNIQUE (id, message_id, filename, size_bytes, content_sha256)
);

CREATE INDEX message_attachment_message_idx ON message_attachment (message_id);

-- ---------------------------------------------------------------- the message's current file
-- All four set or all four null, and when set they must be the stored file's own id, message,
-- name, size and hash (the reference includes the message's own id, so a file of another message
-- never fits). The reference is checked at commit, so one transaction can point the message at a
-- new file and then insert it.
ALTER TABLE message
  ADD COLUMN attachment_id       uuid,
  ADD COLUMN attachment_filename text,
  ADD COLUMN attachment_size     integer,
  ADD COLUMN attachment_sha256   text,
  ADD CONSTRAINT message_attachment_all_or_none CHECK (
    (attachment_id IS NULL AND attachment_filename IS NULL AND attachment_size IS NULL AND attachment_sha256 IS NULL)
    OR (attachment_id IS NOT NULL AND attachment_filename IS NOT NULL AND attachment_size IS NOT NULL AND attachment_sha256 IS NOT NULL)
  ),
  ADD CONSTRAINT message_attachment_current
    FOREIGN KEY (attachment_id, id, attachment_filename, attachment_size, attachment_sha256)
    REFERENCES message_attachment (id, message_id, filename, size_bytes, content_sha256)
    DEFERRABLE INITIALLY DEFERRED;

-- What the owner approved, kept with the approval (null: no file).
ALTER TABLE approval
  ADD COLUMN approved_attachment_filename text,
  ADD COLUMN approved_attachment_sha256   text CHECK (approved_attachment_sha256 ~ '^[0-9a-f]{64}$');

-- ---------------------------------------------------------------- stored files never change in place
-- A file may be added or deleted only while its message is a draft or awaiting approval. Once
-- approved (or later) the file is fixed; the sent file stays with the sent message.
CREATE FUNCTION message_attachment_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  current_status message_status;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'a stored attachment cannot be changed; attach a new file instead' USING ERRCODE = 'KS006';
  END IF;

  SELECT m.status INTO current_status
    FROM message m
   WHERE m.id = CASE WHEN TG_OP = 'INSERT' THEN NEW.message_id ELSE OLD.message_id END
     FOR SHARE;

  IF current_status IS NOT NULL AND current_status NOT IN ('draft', 'pending_approval') THEN
    RAISE EXCEPTION 'an attachment can only change while the message is a draft or awaiting approval'
      USING ERRCODE = 'KS006';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;

CREATE TRIGGER message_attachment_rules BEFORE INSERT OR UPDATE OR DELETE ON message_attachment
  FOR EACH ROW EXECUTE FUNCTION message_attachment_rules();

-- ---------------------------------------------------------------- message rules, now covering the file
-- As in 001, plus: the file columns are content (they may change only in draft or
-- pending_approval), and approved and sending need an active approval whose file hash is the
-- message's file hash (both null when there is no file).
CREATE OR REPLACE FUNCTION message_enforce_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  required_actor text;
  caller text := current_setting('knitting.actor', true);
  content_changed boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' THEN
      RAISE EXCEPTION 'a message must start as draft' USING ERRCODE = 'KS001';
    END IF;
    RETURN NEW;
  END IF;

  NEW.updated_at := now();

  content_changed := (NEW.from_address, NEW.to_address, NEW.subject, NEW.body, NEW.contact_method_id,
                      NEW.draft_version, NEW.content_hash,
                      NEW.attachment_id, NEW.attachment_filename, NEW.attachment_size, NEW.attachment_sha256)
    IS DISTINCT FROM (OLD.from_address, OLD.to_address, OLD.subject, OLD.body, OLD.contact_method_id,
                      OLD.draft_version, OLD.content_hash,
                      OLD.attachment_id, OLD.attachment_filename, OLD.attachment_size, OLD.attachment_sha256);

  IF NEW.crm_message_id IS DISTINCT FROM OLD.crm_message_id THEN
    RAISE EXCEPTION 'crm_message_id cannot change' USING ERRCODE = 'KS003';
  END IF;

  -- Content may change only while the message is a draft or awaiting approval.
  IF content_changed AND NEW.status NOT IN ('draft', 'pending_approval') THEN
    RAISE EXCEPTION 'content can only change in draft or pending_approval' USING ERRCODE = 'KS003';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    SELECT t.actor INTO required_actor
      FROM allowed_transition t
     WHERE t.from_status = OLD.status AND t.to_status = NEW.status;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'transition % -> % is not allowed', OLD.status, NEW.status USING ERRCODE = 'KS001';
    END IF;

    IF caller IS DISTINCT FROM required_actor THEN
      RAISE EXCEPTION 'transition % -> % needs actor %', OLD.status, NEW.status, required_actor
        USING ERRCODE = 'KS002';
    END IF;

    IF NEW.status IN ('approved', 'sending') AND NOT EXISTS (
      SELECT 1 FROM approval a
       WHERE a.message_id = NEW.id AND a.voided_at IS NULL AND a.content_hash = NEW.content_hash
         AND a.approved_attachment_sha256 IS NOT DISTINCT FROM NEW.attachment_sha256
    ) THEN
      RAISE EXCEPTION '% needs an active approval for this content and attachment', NEW.status USING ERRCODE = 'KS004';
    END IF;

    IF NEW.status = 'sending' AND NOT EXISTS (
      SELECT 1 FROM send_reservation r WHERE r.message_id = NEW.id AND r.state = 'open'
    ) THEN
      RAISE EXCEPTION 'sending needs an open reservation' USING ERRCODE = 'KS004';
    END IF;
  END IF;

  RETURN NEW;
END
$$;

-- As in 001, plus: a change of file voids the approval too.
CREATE OR REPLACE FUNCTION message_void_approval() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  file_changed boolean := NEW.attachment_id IS DISTINCT FROM OLD.attachment_id;
BEGIN
  IF NEW.content_hash IS DISTINCT FROM OLD.content_hash
     OR file_changed
     OR (OLD.status = 'approved' AND NEW.status IN ('pending_approval', 'cancelled'))
     OR NEW.status IN ('rejected', 'cancelled') THEN
    UPDATE approval
       SET voided_at = now(),
           void_reason = CASE WHEN NEW.content_hash IS DISTINCT FROM OLD.content_hash OR file_changed
                              THEN 'content changed' ELSE 'status ' || NEW.status END
     WHERE message_id = NEW.id AND voided_at IS NULL;
  END IF;

  RETURN NULL;
END
$$;

-- As in 005, plus: the approval names the message's current file (or none).
CREATE OR REPLACE FUNCTION approval_matches_message() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM message m
     WHERE m.id = NEW.message_id AND m.status = 'pending_approval' AND m.content_hash = NEW.content_hash
  ) THEN
    RAISE EXCEPTION 'approval must match a pending message' USING ERRCODE = 'KS004';
  END IF;

  IF EXISTS (SELECT 1 FROM message m WHERE m.id = NEW.message_id AND m.recipient_outcome IS NOT NULL) THEN
    RAISE EXCEPTION 'an opt-out or bounce is recorded for the recipient' USING ERRCODE = 'KS004';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM message m
     WHERE m.id = NEW.message_id
       AND m.attachment_sha256 IS NOT DISTINCT FROM NEW.approved_attachment_sha256
       AND (m.attachment_sha256 IS NULL OR m.attachment_filename = NEW.approved_attachment_filename)
  ) THEN
    RAISE EXCEPTION 'the approval must name the message''s current attachment' USING ERRCODE = 'KS004';
  END IF;

  RETURN NEW;
END
$$;

-- As in 001, with the two new columns: an approval can only be voided, never edited.
CREATE OR REPLACE FUNCTION approval_only_voids() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.voided_at IS NOT NULL
     OR (NEW.id, NEW.message_id, NEW.content_hash, NEW.approved_by, NEW.approved_at, NEW.approved_subject, NEW.approved_body,
         NEW.approved_attachment_filename, NEW.approved_attachment_sha256)
        IS DISTINCT FROM (OLD.id, OLD.message_id, OLD.content_hash, OLD.approved_by, OLD.approved_at, OLD.approved_subject, OLD.approved_body,
         OLD.approved_attachment_filename, OLD.approved_attachment_sha256) THEN
    RAISE EXCEPTION 'an approval can only be voided once' USING ERRCODE = 'KS004';
  END IF;

  RETURN NEW;
END
$$;

-- ---------------------------------------------------------------- grants
-- Read, add and delete (the trigger above limits when); never update.
GRANT SELECT, INSERT, DELETE ON message_attachment TO knitting_sender_service;
