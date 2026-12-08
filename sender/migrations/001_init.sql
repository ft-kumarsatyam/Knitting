-- Knitting sender schema (CONTRACT.md sections 5, 6, 7).
-- Runs as the database administrator. The service connects as a login role that
-- is a member of knitting_sender_service and gets only the grants at the end.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'knitting_sender_service') THEN
    CREATE ROLE knitting_sender_service NOLOGIN;
  END IF;
END
$$;

CREATE SCHEMA IF NOT EXISTS sender;
SET search_path = sender;

-- ---------------------------------------------------------------- states
CREATE TYPE message_status AS ENUM (
  'draft', 'pending_approval', 'approved', 'rejected', 'sending', 'sent',
  'failed', 'unknown', 'cancelled', 'bounced', 'replied'
);

-- Every allowed transition and who may make it. Anything not listed is refused.
CREATE TABLE allowed_transition (
  from_status message_status NOT NULL,
  to_status   message_status NOT NULL,
  actor       text NOT NULL CHECK (actor IN ('owner', 'system')),
  PRIMARY KEY (from_status, to_status)
);

INSERT INTO allowed_transition (from_status, to_status, actor) VALUES
  ('draft',            'pending_approval', 'owner'),
  ('pending_approval', 'approved',         'owner'),
  ('pending_approval', 'rejected',         'owner'),
  ('approved',         'sending',          'owner'),
  ('approved',         'pending_approval', 'system'),
  ('sending',          'sent',             'system'),
  ('sending',          'failed',           'system'),
  ('sending',          'unknown',          'system'),
  ('unknown',          'sent',             'owner'),
  ('unknown',          'failed',           'owner'),
  ('draft',            'cancelled',        'owner'),
  ('pending_approval', 'cancelled',        'owner'),
  ('approved',         'cancelled',        'owner'),
  ('sent',             'bounced',          'owner'),
  ('sent',             'replied',          'owner');

-- ---------------------------------------------------------------- message
CREATE TABLE message (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  crm_message_id       text NOT NULL UNIQUE,
  status               message_status NOT NULL DEFAULT 'draft',
  from_address         text NOT NULL,
  to_address           text NOT NULL CHECK (to_address = lower(btrim(to_address)) AND to_address <> ''),
  subject              text NOT NULL CHECK (subject !~ '[\r\n]'),
  body                 text NOT NULL CHECK (body !~ '\r'),
  contact_method_id    text NOT NULL,
  draft_version        integer NOT NULL,
  content_hash         text NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  contact_verification text NOT NULL,
  pipeline_entry_id    text,
  -- Display only; not part of the content hash.
  person_name          text,
  facts_used           text,
  evidence             text,
  prompt_version       text,
  model                text,
  gmail_message_id     text,
  gmail_thread_id      text,
  sent_at              timestamptz,
  -- Why a send failed or is unknown: gmail_refused, timeout, server_error,
  -- connection_dropped, unreadable_reply, restart, owner_marked_not_sent, ...
  result_code          text,
  result_detail        text,
  crm_synced_status    message_status,
  crm_sync_attempts    integer NOT NULL DEFAULT 0,
  crm_sync_next_at     timestamptz,
  crm_sync_error       text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX message_status_idx ON message (status);
CREATE INDEX message_to_idx ON message (to_address);

-- ---------------------------------------------------------------- approval
CREATE TABLE approval (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id   uuid NOT NULL REFERENCES message (id),
  content_hash text NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  approved_by  text NOT NULL,
  approved_at  timestamptz NOT NULL DEFAULT now(),
  -- What the owner saw, kept so the page can show the approved version after a CRM edit.
  approved_subject text,
  approved_body    text,
  voided_at    timestamptz,
  void_reason  text
);

CREATE UNIQUE INDEX approval_one_active ON approval (message_id) WHERE voided_at IS NULL;

-- ---------------------------------------------------------------- quota
CREATE TABLE monthly_quota (
  month_key  text PRIMARY KEY CHECK (month_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  accepted   integer NOT NULL DEFAULT 0 CHECK (accepted >= 0),
  reserved   integer NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT monthly_quota_cap CHECK (accepted + reserved <= 400)
);

CREATE TYPE reservation_state AS ENUM ('open', 'unknown', 'accepted', 'released');

CREATE TABLE send_reservation (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key text NOT NULL UNIQUE CHECK (idempotency_key ~ '^[A-Za-z0-9-]{8,100}$'),
  message_id      uuid NOT NULL REFERENCES message (id),
  month_key       text NOT NULL REFERENCES monthly_quota (month_key),
  day_key         date NOT NULL,
  state           reservation_state NOT NULL DEFAULT 'open',
  created_at      timestamptz NOT NULL,
  closed_at       timestamptz,
  provider_result text
);

-- One open, unknown or accepted reservation per message.
CREATE UNIQUE INDEX send_reservation_one_live ON send_reservation (message_id)
  WHERE state IN ('open', 'unknown', 'accepted');
CREATE INDEX send_reservation_day_idx ON send_reservation (day_key)
  WHERE state IN ('open', 'unknown', 'accepted');

-- ---------------------------------------------------------------- suppression, settings, owner, sessions
CREATE TABLE suppression (
  email      text PRIMARY KEY CHECK (email = lower(btrim(email)) AND email <> ''),
  reason     text NOT NULL CHECK (reason IN ('opt_out', 'complaint', 'bounce', 'manual')),
  source     text NOT NULL,
  note       text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE settings (
  id              smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  sending_enabled boolean NOT NULL DEFAULT false,
  -- Lead decision 2026-12-08: 1 to 20 per Asia/Kolkata day.
  daily_limit     integer NOT NULL DEFAULT 10 CHECK (daily_limit BETWEEN 1 AND 20),
  sending_changed_at timestamptz,
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- A new install starts with sending disabled.
INSERT INTO settings DEFAULT VALUES;

CREATE TABLE owner_account (
  id            smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  login         text NOT NULL CHECK (login ~ '^[A-Za-z0-9._-]{3,64}$'),
  password_hash text NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE session (
  token_hash        text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  csrf_token        text NOT NULL,
  login             text NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  last_seen_at      timestamptz NOT NULL DEFAULT now(),
  expires_at        timestamptz NOT NULL,
  oauth_state       text,
  oauth_state_until timestamptz
);

CREATE TABLE gmail_credential (
  id                      smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  email                   text NOT NULL,
  scope                   text NOT NULL CHECK (scope = 'https://www.googleapis.com/auth/gmail.send'),
  refresh_token_encrypted text NOT NULL CHECK (refresh_token_encrypted LIKE 'v1:%'),
  connected_at            timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- audit (append-only)
CREATE TABLE audit_event (
  id         bigserial PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT now(),
  actor      text NOT NULL,
  action     text NOT NULL,
  message_id uuid,
  details    jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX audit_event_message_idx ON audit_event (message_id);

CREATE FUNCTION audit_event_is_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_event is append-only' USING ERRCODE = 'insufficient_privilege';
END
$$;

CREATE TRIGGER audit_event_no_update BEFORE UPDATE OR DELETE ON audit_event
  FOR EACH ROW EXECUTE FUNCTION audit_event_is_append_only();
CREATE TRIGGER audit_event_no_truncate BEFORE TRUNCATE ON audit_event
  FOR EACH STATEMENT EXECUTE FUNCTION audit_event_is_append_only();

-- ---------------------------------------------------------------- message rules in the database
-- The caller names itself with: SELECT set_config('knitting.actor', 'owner' | 'system', true)
CREATE FUNCTION message_enforce_rules() RETURNS trigger LANGUAGE plpgsql AS $$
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
                      NEW.draft_version, NEW.content_hash)
    IS DISTINCT FROM (OLD.from_address, OLD.to_address, OLD.subject, OLD.body, OLD.contact_method_id,
                      OLD.draft_version, OLD.content_hash);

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

    IF NEW.status = 'approved' AND NOT EXISTS (
      SELECT 1 FROM approval a
       WHERE a.message_id = NEW.id AND a.voided_at IS NULL AND a.content_hash = NEW.content_hash
    ) THEN
      RAISE EXCEPTION 'approved needs an active approval for this content' USING ERRCODE = 'KS004';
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

CREATE TRIGGER message_rules BEFORE INSERT OR UPDATE ON message
  FOR EACH ROW EXECUTE FUNCTION message_enforce_rules();

-- Any content edit, and leaving approved for anything but sending, voids the approval.
CREATE FUNCTION message_void_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.content_hash IS DISTINCT FROM OLD.content_hash
     OR (OLD.status = 'approved' AND NEW.status IN ('pending_approval', 'cancelled'))
     OR NEW.status IN ('rejected', 'cancelled') THEN
    UPDATE approval
       SET voided_at = now(),
           void_reason = CASE WHEN NEW.content_hash IS DISTINCT FROM OLD.content_hash
                              THEN 'content changed' ELSE 'status ' || NEW.status END
     WHERE message_id = NEW.id AND voided_at IS NULL;
  END IF;

  RETURN NULL;
END
$$;

CREATE TRIGGER message_void_approval AFTER UPDATE ON message
  FOR EACH ROW EXECUTE FUNCTION message_void_approval();

-- An approval must match the message content at the moment it is given.
CREATE FUNCTION approval_matches_message() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM message m
     WHERE m.id = NEW.message_id AND m.status = 'pending_approval' AND m.content_hash = NEW.content_hash
  ) THEN
    RAISE EXCEPTION 'approval must match a pending message' USING ERRCODE = 'KS004';
  END IF;

  RETURN NEW;
END
$$;

CREATE TRIGGER approval_matches_message BEFORE INSERT ON approval
  FOR EACH ROW EXECUTE FUNCTION approval_matches_message();

CREATE FUNCTION approval_only_voids() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.voided_at IS NOT NULL
     OR (NEW.id, NEW.message_id, NEW.content_hash, NEW.approved_by, NEW.approved_at, NEW.approved_subject, NEW.approved_body)
        IS DISTINCT FROM (OLD.id, OLD.message_id, OLD.content_hash, OLD.approved_by, OLD.approved_at, OLD.approved_subject, OLD.approved_body) THEN
    RAISE EXCEPTION 'an approval can only be voided once' USING ERRCODE = 'KS004';
  END IF;

  RETURN NEW;
END
$$;

CREATE TRIGGER approval_only_voids BEFORE UPDATE ON approval
  FOR EACH ROW EXECUTE FUNCTION approval_only_voids();

-- Reservations: open -> accepted | released | unknown, unknown -> accepted | released.
CREATE FUNCTION reservation_enforce_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'open' THEN
      RAISE EXCEPTION 'a reservation must start open' USING ERRCODE = 'KS005';
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.id, NEW.idempotency_key, NEW.message_id, NEW.month_key, NEW.day_key, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.idempotency_key, OLD.message_id, OLD.month_key, OLD.day_key, OLD.created_at) THEN
    RAISE EXCEPTION 'reservation identity cannot change' USING ERRCODE = 'KS005';
  END IF;

  IF NEW.state IS DISTINCT FROM OLD.state AND NOT (
       (OLD.state = 'open' AND NEW.state IN ('accepted', 'released', 'unknown'))
    OR (OLD.state = 'unknown' AND NEW.state IN ('accepted', 'released'))
  ) THEN
    RAISE EXCEPTION 'reservation % -> % is not allowed', OLD.state, NEW.state USING ERRCODE = 'KS005';
  END IF;

  RETURN NEW;
END
$$;

CREATE TRIGGER reservation_rules BEFORE INSERT OR UPDATE ON send_reservation
  FOR EACH ROW EXECUTE FUNCTION reservation_enforce_rules();

CREATE TRIGGER reservation_no_delete BEFORE DELETE ON send_reservation
  FOR EACH ROW EXECUTE FUNCTION audit_event_is_append_only();

-- ---------------------------------------------------------------- grants for the service role
GRANT USAGE ON SCHEMA sender TO knitting_sender_service;
GRANT SELECT ON allowed_transition, owner_account TO knitting_sender_service;
GRANT SELECT, INSERT, UPDATE ON message, approval, monthly_quota, send_reservation, settings
  TO knitting_sender_service;
GRANT SELECT, INSERT, DELETE ON suppression TO knitting_sender_service;
GRANT SELECT, INSERT, UPDATE, DELETE ON session, gmail_credential TO knitting_sender_service;
GRANT SELECT, INSERT ON audit_event TO knitting_sender_service;
GRANT USAGE ON SEQUENCE audit_event_id_seq TO knitting_sender_service;
