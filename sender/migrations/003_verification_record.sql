-- T7 (browser test, 2026-12-08): keep who verified the recipient address and
-- when, as read from the CRM contact method, so the review page can show it.
-- Display only: not part of the content hash, and Send still re-reads the
-- verification state from the CRM. Existing grants on message cover the new columns.
SET search_path = sender;

ALTER TABLE message
  ADD COLUMN contact_verification_provider text CHECK (length(contact_verification_provider) <= 200),
  ADD COLUMN contact_verified_at timestamptz,
  ADD COLUMN contact_verification_reason text CHECK (length(contact_verification_reason) <= 500);
