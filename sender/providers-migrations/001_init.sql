-- Providers service: its own database. It holds provider keys (encrypted), caps and usage.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'knitting_providers_service') THEN
    CREATE ROLE knitting_providers_service NOLOGIN;
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS providers;
SET search_path = providers;

CREATE TABLE owner_account (
  id            integer PRIMARY KEY CHECK (id = 1),
  login         text NOT NULL,
  password_hash text NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE session (
  token_hash        text PRIMARY KEY,
  csrf_token        text NOT NULL,
  login             text NOT NULL,
  created_at        timestamptz NOT NULL,
  last_seen_at      timestamptz NOT NULL,
  expires_at        timestamptz NOT NULL,
  oauth_state       text,
  oauth_state_until timestamptz
);

CREATE TABLE provider (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  adapter           text NOT NULL,
  name              text NOT NULL UNIQUE CHECK (btrim(name) <> ''),
  enabled           boolean NOT NULL DEFAULT false,
  paid              boolean NOT NULL,
  config            jsonb NOT NULL,
  secret            text,
  monthly_cap_paise bigint CHECK (monthly_cap_paise >= 0),
  monthly_calls     integer CHECK (monthly_calls >= 0),
  monthly_fee_paise bigint NOT NULL DEFAULT 0 CHECK (monthly_fee_paise >= 0),
  tested_at         timestamptz,
  test_ok           boolean,
  test_message      text,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE choice (
  capability  text PRIMARY KEY,
  primary_id  uuid REFERENCES provider (id) ON DELETE SET NULL,
  fallback_id uuid REFERENCES provider (id) ON DELETE SET NULL,
  CHECK (primary_id IS DISTINCT FROM fallback_id OR primary_id IS NULL)
);

CREATE TABLE settings (
  id             integer PRIMARY KEY CHECK (id = 1),
  cap_paise      bigint NOT NULL CHECK (cap_paise >= 0),
  alert_percent  integer NOT NULL CHECK (alert_percent BETWEEN 1 AND 100),
  inr_per_usd    numeric NOT NULL CHECK (inr_per_usd > 0),
  tax_percent    numeric NOT NULL CHECK (tax_percent >= 0)
);
INSERT INTO settings VALUES (1, 190000, 80, 93, 18);

-- Kept when a provider is removed, so spend never disappears from the month.
CREATE TABLE usage (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id   uuid REFERENCES provider (id) ON DELETE SET NULL,
  provider_name text NOT NULL,
  capability    text NOT NULL,
  state         text NOT NULL CHECK (state IN ('running', 'done', 'failed', 'unknown', 'refused')),
  cost_paise    bigint NOT NULL CHECK (cost_paise >= 0),
  input_tokens  integer,
  output_tokens integer,
  model         text,
  error_kind    text,
  message       text,
  created_at    timestamptz NOT NULL
);
CREATE INDEX usage_month ON usage (created_at);

CREATE TABLE audit_event (
  id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at      timestamptz NOT NULL DEFAULT now(),
  actor   text NOT NULL,
  action  text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'
);

GRANT USAGE ON SCHEMA providers TO knitting_providers_service;
GRANT SELECT ON owner_account TO knitting_providers_service;
GRANT SELECT, INSERT, UPDATE, DELETE ON session, provider, choice TO knitting_providers_service;
GRANT SELECT, UPDATE ON settings TO knitting_providers_service;
GRANT SELECT, INSERT, UPDATE ON usage TO knitting_providers_service;
GRANT SELECT, INSERT ON audit_event TO knitting_providers_service;
