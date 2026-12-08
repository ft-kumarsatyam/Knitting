// Email finding and verification. Only VALID can ever be queued for sending, and a found
// address is never reported as verified.
import { requestJson } from './http-json.ts';
import { ProviderError, type Adapter, type CallContext } from './types.ts';

type State = 'VALID' | 'INVALID' | 'RISKY' | 'CATCH_ALL' | 'UNKNOWN' | 'ROLE_BASED' | 'DISPOSABLE';

const addressOf = (input: unknown): string => {
  const address = (input as { address?: unknown })?.address;

  if (typeof address !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
    throw new ProviderError('bad_request', 'Give one email address.');
  }

  return address;
};

const checked = ({ now }: CallContext, state: State, reason: string, confidence?: number) => ({
  output: { state, reason, confidence, checkedAt: now().toISOString() },
  usd: 0,
});

// Header, not the query string, so the key cannot end up in a logged address.
const hunterGet = (context: CallContext, path: string) =>
  requestJson(context.fetch, `https://api.hunter.io/v2${path}`, { headers: { 'X-API-KEY': context.secret } });

const hunter: Adapter = {
  key: 'hunter',
  label: 'Hunter',
  section: 'Email finding and verification',
  capabilities: ['email.find', 'email.verify'],
  paid: false,
  fields: [],
  secret: { label: 'API key', required: true },

  async test(context) {
    const data = (await hunterGet(context, '/account'))?.data;
    const requests = data?.requests ?? {};
    const left = requests.credits
      ? `${requests.credits.remaining} credits left`
      : `${requests.searches?.remaining ?? '?'} searches and ${requests.verifications?.remaining ?? '?'} checks left`;

    return `${data?.plan_name ?? 'Unknown'} plan: ${left}, resets ${data?.reset_date ?? 'unknown'}.`;
  },

  estimateUsd: () => 0,

  async invoke(capability, input, context) {
    if (capability === 'email.find') {
      const { domain, firstName, lastName } = input as Record<string, unknown>;

      if (typeof domain !== 'string' || typeof firstName !== 'string' || typeof lastName !== 'string' || !domain || !firstName || !lastName) {
        throw new ProviderError('bad_request', 'Finding an email needs domain, firstName and lastName.');
      }

      const query = new URLSearchParams({ domain, first_name: firstName, last_name: lastName });
      const data = (await hunterGet(context, `/email-finder?${query}`))?.data;

      return {
        output: {
          address: typeof data?.email === 'string' ? data.email : null,
          score: typeof data?.score === 'number' ? data.score : null,
          sources: Array.isArray(data?.sources) ? data.sources.map((source: any) => source?.uri).filter(Boolean).slice(0, 5) : [],
          verified: false,
        },
        usd: 0,
      };
    }

    const data = (await hunterGet(context, `/email-verifier?email=${encodeURIComponent(addressOf(input))}`))?.data;

    if (typeof data?.status !== 'string') throw new ProviderError('unclear', 'Hunter sent an answer that could not be read.');

    const score = typeof data.score === 'number' ? data.score : undefined;

    if (data.disposable || data.status === 'disposable') return checked(context, 'DISPOSABLE', 'throwaway mail service', score);
    if (data.status === 'invalid') return checked(context, 'INVALID', 'reported as invalid', score);
    if (data.accept_all || data.status === 'accept_all') return checked(context, 'CATCH_ALL', 'the domain accepts any address', score);
    if (data.status === 'valid') {
      return data.result === 'risky' ? checked(context, 'RISKY', 'reported as risky', score) : checked(context, 'VALID', 'reported as valid', score);
    }

    return checked(context, 'UNKNOWN', `reported as ${data.status}`, score);
  },
};

const reacherCheck = ({ config, secret, fetch }: CallContext, address: string) =>
  requestJson(fetch, `${config.url!.replace(/\/+$/, '')}/v0/check_email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(secret ? { 'x-reacher-secret': secret } : {}) },
    body: JSON.stringify({ to_email: address }),
  });

const reacher: Adapter = {
  key: 'reacher',
  label: 'Reacher (your own server)',
  section: 'Email finding and verification',
  capabilities: ['email.verify'],
  paid: false,
  fields: [{ name: 'url', label: 'Server address', type: 'url', required: true }],
  secret: { label: 'Secret (only if your server asks)', required: false },

  async test(context) {
    await reacherCheck(context, 'connection-test@example.com');

    return 'The server answered.';
  },

  estimateUsd: () => 0,

  async invoke(_capability, input, context) {
    const body = await reacherCheck(context, addressOf(input));

    if (typeof body?.is_reachable !== 'string') throw new ProviderError('unclear', 'Reacher sent an answer that could not be read.');
    if (body.misc?.is_disposable) return checked(context, 'DISPOSABLE', 'throwaway mail service');
    if (body.syntax?.is_valid_syntax === false || body.is_reachable === 'invalid') return checked(context, 'INVALID', 'the mail server does not accept it');
    if (body.smtp?.is_catch_all) return checked(context, 'CATCH_ALL', 'the domain accepts any address');
    if (body.misc?.is_role_account) return checked(context, 'ROLE_BASED', 'a shared mailbox');
    if (body.is_reachable === 'safe') return checked(context, 'VALID', 'the mail server accepts it');
    if (body.is_reachable === 'risky') return checked(context, 'RISKY', 'delivery is doubtful');

    return checked(context, 'UNKNOWN', 'the mail server gave no clear answer');
  },
};

export const EMAIL_ADAPTERS: Adapter[] = [hunter, reacher];
