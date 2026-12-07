-- M2 fixes (2026-12-08).
-- CONTRACT 3a: keep where the recipient address came from and which address the
-- check actually ran on, as read from the CRM contact method. Approve, the send
-- confirmation and Send each re-read the CRM and refuse unless the state is VALID,
-- the origin is stated and not a pattern guess, the provider and time are set, and
-- the checked address is the recipient. Not part of the content hash.
-- Existing grants on message cover the new columns.
SET search_path = sender;

ALTER TABLE message
  ADD COLUMN contact_source text CHECK (length(contact_source) <= 50),
  ADD COLUMN contact_verified_address text CHECK (length(contact_verified_address) <= 320);

-- L-D: a message Gmail accepted (its message id is stored) can never become
-- failed: "It was not sent" would free a quota place for an email that went out.
-- NOT VALID: checked for every new or changed row; rows from before are left as they are.
ALTER TABLE message
  ADD CONSTRAINT message_failed_has_no_gmail_id CHECK (status <> 'failed' OR gmail_message_id IS NULL) NOT VALID;
