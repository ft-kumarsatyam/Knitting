-- G2 review fixes (2026-12-08).
-- M1: one matching key for addresses, so suppression and the earlier-contact
--     warning cannot be bypassed with a +tag or Gmail dots. Mail still goes to
--     the address as written; the key is only for matching.
-- L1: the monthly quota counters are kept by a trigger on send_reservation;
--     the service can no longer write them.
SET search_path = sender;

-- ---------------------------------------------------------------- M1 address key
-- lower(trim(address)); the local part loses everything from the first '+';
-- for gmail.com and googlemail.com the local part also loses dots and the
-- domain becomes gmail.com.
CREATE FUNCTION address_key(address text) RETURNS text
  LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
  SET search_path = pg_catalog
AS $$
DECLARE
  a text := lower(btrim(address));
  at_pos integer := strpos(reverse(a), '@');
  local_part text;
  domain text;
BEGIN
  IF at_pos = 0 THEN
    RETURN a;
  END IF;

  local_part := left(a, length(a) - at_pos);
  domain := right(a, at_pos - 1);
  local_part := split_part(local_part, '+', 1);

  IF domain IN ('gmail.com', 'googlemail.com') THEN
    domain := 'gmail.com';
    local_part := replace(local_part, '.', '');
  END IF;

  RETURN local_part || '@' || domain;
END
$$;

-- One suppression entry per person; lookups by key use this index.
CREATE UNIQUE INDEX suppression_address_key ON suppression (address_key(email));
CREATE INDEX message_to_key_idx ON message (address_key(to_address));

-- ---------------------------------------------------------------- L1 quota counters by trigger
-- open on insert: reserved + 1 (the cap check constraint still applies).
-- open|unknown -> accepted: reserved - 1, accepted + 1.
-- open|unknown -> released: reserved - 1.
-- open -> unknown: no change (it keeps counting until the owner decides).
CREATE FUNCTION reservation_keep_quota() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = sender, pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE monthly_quota SET reserved = reserved + 1, updated_at = now() WHERE month_key = NEW.month_key;
  ELSIF NEW.state IS DISTINCT FROM OLD.state AND OLD.state IN ('open', 'unknown') THEN
    IF NEW.state = 'accepted' THEN
      UPDATE monthly_quota SET reserved = reserved - 1, accepted = accepted + 1, updated_at = now()
       WHERE month_key = NEW.month_key;
    ELSIF NEW.state = 'released' THEN
      UPDATE monthly_quota SET reserved = reserved - 1, updated_at = now() WHERE month_key = NEW.month_key;
    END IF;
  END IF;

  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION reservation_keep_quota() FROM PUBLIC;

-- Runs after reservation_rules has accepted the change.
CREATE TRIGGER reservation_keep_quota AFTER INSERT OR UPDATE OF state ON send_reservation
  FOR EACH ROW EXECUTE FUNCTION reservation_keep_quota();

-- The service may create a month row (counters start at 0) and lock it with
-- SELECT ... FOR UPDATE, which needs UPDATE on one column; it gets updated_at only.
REVOKE INSERT, UPDATE, DELETE ON monthly_quota FROM knitting_sender_service;
GRANT INSERT (month_key) ON monthly_quota TO knitting_sender_service;
GRANT UPDATE (updated_at) ON monthly_quota TO knitting_sender_service;
