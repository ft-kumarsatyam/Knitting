// Optional: Hunter's email verifier (GET /v2/email-verifier). Each call uses the owner's allowance.
// Written from the documented response format; never run against the real service.
import { type EmailVerifier, type VerificationOutcome } from 'src/contacts/verification';

const FAILURES: Record<number, string> = {
  202: 'still checking, try again later',
  401: 'the key was refused',
  403: 'rate limited',
  429: 'the usage limit is reached',
};

export const hunterVerifier = ({
  apiKey,
  fetch = globalThis.fetch,
  now = () => new Date(),
}: {
  apiKey: string;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
}): EmailVerifier => ({
  name: 'hunter',
  verify: async (address) => {
    // The key goes in a header so that it cannot end up in a logged address.
    const response = await fetch(`https://api.hunter.io/v2/email-verifier?email=${encodeURIComponent(address)}`, {
      headers: { 'X-API-KEY': apiKey },
      signal: AbortSignal.timeout(30_000),
    });

    if (response.status !== 200) throw new Error(FAILURES[response.status] ?? `answered with HTTP ${response.status}`);

    const data: any = ((await response.json()) as any)?.data;

    if (typeof data?.status !== 'string') throw new Error('sent an answer that could not be read');

    const outcome = (state: VerificationOutcome['state'], reason: string): VerificationOutcome => ({
      provider: 'hunter',
      state,
      reason,
      confidence: typeof data.score === 'number' ? data.score : undefined,
      checkedAt: now().toISOString(),
    });

    if (data.disposable || data.status === 'disposable') return outcome('DISPOSABLE', 'throwaway mail service');
    if (data.status === 'invalid') return outcome('INVALID', 'reported as invalid');
    if (data.accept_all || data.status === 'accept_all') return outcome('CATCH_ALL', 'the domain accepts any address');
    if (data.status === 'valid') {
      return data.result === 'risky' ? outcome('RISKY', 'reported as risky') : outcome('VALID', 'reported as valid');
    }

    return outcome('UNKNOWN', `reported as ${data.status}`);
  },
});
