import { hunterVerifier } from 'src/contacts/providers/hunter';
import { reacherVerifier } from 'src/contacts/providers/reacher';
import { type EmailVerifier } from 'src/contacts/verification';

// Only checkers with a setting are used. With none, everything else still works.
export const configuredVerifiers = (settings: Record<string, string | undefined>): EmailVerifier[] => {
  const url = settings.REACHER_URL?.trim();
  const apiKey = settings.HUNTER_API_KEY?.trim();

  return [
    ...(url ? [reacherVerifier({ url, secret: settings.REACHER_SECRET?.trim() })] : []),
    ...(apiKey ? [hunterVerifier({ apiKey })] : []),
  ];
};
