-- G6 review finding M3 (2026-12-08): an opt-out or bounce recorded as a pipeline entry
-- outcome in the CRM stops the sender. Approve, the send confirmation and Send each read
-- the CRM again; the result of that read is kept here (null when nothing is recorded), so
-- the review page can say why and the database can refuse to go past it.
-- Not part of the content hash. Existing grants on message cover the new columns.
SET search_path = sender;

ALTER TABLE message
  ADD COLUMN recipient_outcome text CHECK (recipient_outcome IN ('OPT_OUT', 'BOUNCED')),
  ADD COLUMN recipient_outcome_entry_id text CHECK (length(recipient_outcome_entry_id) <= 100),
  ADD COLUMN recipient_outcome_match text CHECK (recipient_outcome_match IN ('draft', 'person', 'address'));

-- Send stores the read it was checked against when it reserves: it can never be one with an outcome.
ALTER TABLE message
  ADD CONSTRAINT message_sending_has_no_recipient_outcome CHECK (status <> 'sending' OR recipient_outcome IS NULL);

-- An approval must match the message content at the moment it is given, and the last CRM read
-- must not show an opt-out or bounce for the recipient.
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

  RETURN NEW;
END
$$;
