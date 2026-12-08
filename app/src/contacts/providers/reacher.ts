// Optional: a Reacher server the owner runs (check-if-email-exists, POST /v0/check_email).
// Written from the documented response format; never run against a real server.
import { type EmailVerifier, type VerificationOutcome } from 'src/contacts/verification';

export const reacherVerifier = ({
  url,
  secret,
  fetch = globalThis.fetch,
  now = () => new Date(),
}: {
  url: string;
  secret?: string;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
}): EmailVerifier => ({
  name: 'reacher',
  verify: async (address) => {
    const response = await fetch(`${url.replace(/\/+$/, '')}/v0/check_email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(secret ? { 'x-reacher-secret': secret } : {}) },
      body: JSON.stringify({ to_email: address }),
      signal: AbortSignal.timeout(30_000),
    });

    if (!response.ok) throw new Error(`answered with HTTP ${response.status}`);

    const body: any = await response.json();

    if (typeof body?.is_reachable !== 'string') throw new Error('sent an answer that could not be read');

    const outcome = (state: VerificationOutcome['state'], reason: string): VerificationOutcome => ({
      provider: 'reacher',
      state,
      reason,
      checkedAt: now().toISOString(),
    });

    if (body.misc?.is_disposable) return outcome('DISPOSABLE', 'throwaway mail service');
    if (body.syntax?.is_valid_syntax === false || body.is_reachable === 'invalid') {
      return outcome('INVALID', 'the mail server does not accept it');
    }
    if (body.smtp?.is_catch_all) return outcome('CATCH_ALL', 'the domain accepts any address');
    if (body.misc?.is_role_account) return outcome('ROLE_BASED', 'a shared mailbox');
    if (body.is_reachable === 'safe') return outcome('VALID', 'the mail server accepts it');
    if (body.is_reachable === 'risky') return outcome('RISKY', 'delivery is doubtful');

    return outcome('UNKNOWN', 'the mail server gave no clear answer');
  },
});
