// Providers, choices and limits. Keys are sealed before they are stored and only opened to make a call.
import type { SecretBox } from '../crypto/secret-box.ts';
import { pgCode, type Db } from '../db/pool.ts';
import { adapterFor } from './registry.ts';
import { CAPABILITIES, type Adapter, type Capability, type Config } from './types.ts';

/** A message meant for the owner. */
export class InputError extends Error {}

export type Provider = {
  id: string;
  adapter: string;
  name: string;
  enabled: boolean;
  paid: boolean;
  config: Config;
  secret: string | null;
  monthlyCapPaise: number | null;
  monthlyCalls: number | null;
  monthlyFeePaise: number;
  testedAt: Date | null;
  testOk: boolean | null;
  testMessage: string | null;
};

export type Settings = { capPaise: number; alertPercent: number; inrPerUsd: number; taxPercent: number };

const toProvider = (row: any): Provider => ({
  id: row.id,
  adapter: row.adapter,
  name: row.name,
  enabled: row.enabled,
  paid: row.paid,
  config: row.config,
  secret: row.secret,
  monthlyCapPaise: row.monthly_cap_paise === null ? null : Number(row.monthly_cap_paise),
  monthlyCalls: row.monthly_calls,
  monthlyFeePaise: Number(row.monthly_fee_paise),
  testedAt: row.tested_at,
  testOk: row.test_ok,
  testMessage: row.test_message,
});

export const audit = async (db: Db, action: string, details: Record<string, unknown> = {}, actor = 'owner'): Promise<void> => {
  await db.query('INSERT INTO audit_event (actor, action, details) VALUES ($1, $2, $3)', [actor, action, JSON.stringify(details)]);
};

export const listProviders = async (db: Db): Promise<Provider[]> =>
  (await db.query('SELECT * FROM provider ORDER BY created_at, name')).rows.map(toProvider);

export const getProvider = async (db: Db, id: string): Promise<Provider | null> => {
  const { rows } = await db.query('SELECT * FROM provider WHERE id = $1', [id]);

  return rows[0] ? toProvider(rows[0]) : null;
};

// `env:PROVIDER_...` reads the key from the environment. Only that prefix, so no setting can
// name the service's own database password or encryption key.
const ENV_REFERENCE = /^env:(PROVIDER_[A-Z0-9_]+)$/;

export const openSecret = (box: SecretBox, provider: Provider, env: Record<string, string | undefined> = process.env): string => {
  if (!provider.secret) return '';

  const value = box.open(provider.secret);
  const reference = ENV_REFERENCE.exec(value);

  if (!reference) return value;

  const found = env[reference[1]!];

  if (!found) throw new InputError(`The environment variable ${reference[1]} is not set.`);

  return found;
};

const number = (label: string, raw: string, { integer = false } = {}): number => {
  const value = Number(raw);

  if (raw.trim() === '' || !Number.isFinite(value) || value < 0 || value > 1e9 || (integer && !Number.isInteger(value))) {
    throw new InputError(`${label} must be ${integer ? 'a whole number' : 'a number'} of 0 or more.`);
  }

  return value;
};

/** https anywhere; plain http only to this machine. */
const checkUrl = (label: string, raw: string): string => {
  let url: URL;

  try {
    url = new URL(raw);
  } catch {
    throw new InputError(`${label} is not a web address.`);
  }

  const local = ['127.0.0.1', 'localhost', 'host.docker.internal'].includes(url.hostname);

  if (url.username || url.password || url.search || url.hash || !(url.protocol === 'https:' || (url.protocol === 'http:' && local))) {
    throw new InputError(`${label} must start with https:// (http:// only for this machine), with no password or query.`);
  }

  return raw.replace(/\/+$/, '');
};

export type ProviderForm = {
  name: string;
  paid: boolean;
  secret: string;
  fields: Record<string, string>;
  monthlyCapInr: string;
  monthlyCalls: string;
  monthlyFeeInr: string;
};

const readForm = (adapter: Adapter, form: ProviderForm) => {
  const name = form.name.trim();

  if (!name || name.length > 60) throw new InputError('Give it a name of up to 60 characters.');

  const config: Config = {};

  for (const field of adapter.fields) {
    const value = (form.fields[field.name] ?? '').trim();

    if (!value) {
      if (field.required) throw new InputError(`${field.label} is required.`);
      continue;
    }

    if (value.length > 500) throw new InputError(`${field.label} is too long.`);
    if (field.type === 'number') number(field.label, value);
    config[field.name] = field.type === 'url' ? checkUrl(field.label, value) : value;
  }

  const paise = (label: string, raw: string) => Math.round(number(label, raw) * 100);

  return {
    name,
    config,
    monthlyCapPaise: form.monthlyCapInr.trim() ? paise('Monthly spending cap', form.monthlyCapInr) : null,
    monthlyCalls: form.monthlyCalls.trim() ? number('Monthly call limit', form.monthlyCalls, { integer: true }) : null,
    monthlyFeePaise: form.monthlyFeeInr.trim() ? paise('Monthly subscription fee', form.monthlyFeeInr) : 0,
  };
};

const sealed = (box: SecretBox, secret: string): string | null => {
  if (!secret) return null;
  if (secret.length > 1000) throw new InputError('That key is too long.');
  if (secret.startsWith('env:') && !ENV_REFERENCE.test(secret)) {
    throw new InputError('An environment reference must look like env:PROVIDER_NAME.');
  }

  return box.seal(secret);
};

const duplicateName = (error: unknown): never => {
  if (pgCode(error) === '23505') throw new InputError('Another provider already has that name.');
  throw error;
};

/** New providers are always created switched off. */
export const createProvider = async (db: Db, box: SecretBox, adapterKey: string, form: ProviderForm): Promise<string> => {
  const adapter = adapterFor(adapterKey);

  if (!adapter) throw new InputError('Unknown provider type.');

  const values = readForm(adapter, form);
  const secret = form.secret.trim();

  if (adapter.secret.required && !secret) throw new InputError(`${adapter.secret.label} is required.`);

  const { rows } = await db
    .query(
      `INSERT INTO provider (adapter, name, paid, config, secret, monthly_cap_paise, monthly_calls, monthly_fee_paise)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [adapter.key, values.name, form.paid, values.config, sealed(box, secret), values.monthlyCapPaise, values.monthlyCalls, values.monthlyFeePaise],
    )
    .catch(duplicateName);

  await audit(db, 'provider.added', { name: values.name, adapter: adapter.key });

  return rows[0].id;
};

/**
 * An empty key keeps the stored one. Changing an address needs the password and the key typed
 * again, so a saved key can never be pointed somewhere new. Turning a free provider into a
 * paid one switches it off until it is approved again.
 */
export const updateProvider = async (
  db: Db,
  box: SecretBox,
  id: string,
  form: ProviderForm,
  passwordOk: () => Promise<boolean>,
): Promise<void> => {
  const current = await getProvider(db, id);
  const adapter = current && adapterFor(current.adapter);

  if (!current || !adapter) throw new InputError('That provider no longer exists.');

  const values = readForm(adapter, form);
  const secret = form.secret.trim();
  const moved = adapter.fields.some((field) => field.type === 'url' && (current.config[field.name] ?? '') !== (values.config[field.name] ?? ''));

  if (moved) {
    if (current.secret && !secret) throw new InputError('You changed the address, so type the key again.');
    if (!(await passwordOk())) throw new InputError('You changed the address, so your password is needed.');
  }

  const enabled = current.enabled && !(form.paid && !current.paid) && !moved;

  await db
    .query(
      `UPDATE provider SET name = $2, paid = $3, config = $4, secret = COALESCE($5, secret), monthly_cap_paise = $6,
         monthly_calls = $7, monthly_fee_paise = $8, enabled = $9, tested_at = NULL, test_ok = NULL, test_message = NULL
       WHERE id = $1`,
      [id, values.name, form.paid, values.config, sealed(box, secret), values.monthlyCapPaise, values.monthlyCalls, values.monthlyFeePaise, enabled],
    )
    .catch(duplicateName);
  await audit(db, 'provider.changed', { name: values.name, keyReplaced: Boolean(secret), addressChanged: moved });
};

export const setEnabled = async (db: Db, id: string, enabled: boolean, approvedPaid: boolean): Promise<void> => {
  const provider = await getProvider(db, id);

  if (!provider) throw new InputError('That provider no longer exists.');
  if (enabled && provider.paid && !approvedPaid) throw new InputError('Tick the box to approve using this paid provider.');

  await db.query('UPDATE provider SET enabled = $2 WHERE id = $1', [id, enabled]);
  await audit(db, enabled ? 'provider.enabled' : 'provider.disabled', { name: provider.name, paid: provider.paid });
};

export const removeProvider = async (db: Db, id: string): Promise<void> => {
  const { rows } = await db.query('DELETE FROM provider WHERE id = $1 RETURNING name', [id]);

  if (rows[0]) await audit(db, 'provider.removed', { name: rows[0].name });
};

export type Choice = { primaryId: string | null; fallbackId: string | null };

export const getChoices = async (db: Db): Promise<Partial<Record<Capability, Choice>>> => {
  const { rows } = await db.query('SELECT capability, primary_id, fallback_id FROM choice');

  return Object.fromEntries(rows.map((row) => [row.capability, { primaryId: row.primary_id, fallbackId: row.fallback_id }]));
};

export const setChoice = async (db: Db, capability: Capability, primaryId: string | null, fallbackId: string | null): Promise<void> => {
  if (primaryId && primaryId === fallbackId) throw new InputError('The fallback must be a different provider.');
  if (fallbackId && !primaryId) throw new InputError('Choose a primary provider before a fallback.');

  for (const id of [primaryId, fallbackId]) {
    if (!id) continue;

    const provider = await getProvider(db, id);

    if (!provider || !adapterFor(provider.adapter)?.capabilities.includes(capability)) {
      throw new InputError(`That provider cannot do ${CAPABILITIES[capability].toLowerCase()}.`);
    }
  }

  await db.query(
    `INSERT INTO choice (capability, primary_id, fallback_id) VALUES ($1, $2, $3)
     ON CONFLICT (capability) DO UPDATE SET primary_id = $2, fallback_id = $3`,
    [capability, primaryId, fallbackId],
  );
  await audit(db, 'choice.changed', { capability, primaryId, fallbackId });
};

export const getSettings = async (db: Pick<Db, 'query'>, lock = false): Promise<Settings> => {
  const { rows } = await db.query(`SELECT * FROM settings WHERE id = 1${lock ? ' FOR UPDATE' : ''}`);
  const row = rows[0];

  return { capPaise: Number(row.cap_paise), alertPercent: row.alert_percent, inrPerUsd: Number(row.inr_per_usd), taxPercent: Number(row.tax_percent) };
};

export const saveSettings = async (db: Db, form: { capInr: string; alertPercent: string; inrPerUsd: string; taxPercent: string }) => {
  const cap = Math.round(number('Monthly spending cap', form.capInr) * 100);
  const alert = number('Alert percentage', form.alertPercent, { integer: true });
  const rate = number('Rupees per dollar', form.inrPerUsd);
  const tax = number('Tax percentage', form.taxPercent);

  if (alert < 1 || alert > 100) throw new InputError('The alert percentage must be from 1 to 100.');
  if (rate < 1) throw new InputError('Rupees per dollar must be at least 1.');

  await db.query('UPDATE settings SET cap_paise = $1, alert_percent = $2, inr_per_usd = $3, tax_percent = $4 WHERE id = 1', [cap, alert, rate, tax]);
  await audit(db, 'settings.changed', { capPaise: cap, alert, rate, tax });
};
