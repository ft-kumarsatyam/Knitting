import { hunterVerifier } from 'src/contacts/providers/hunter';
import { reacherVerifier } from 'src/contacts/providers/reacher';
import { type EmailVerifier } from 'src/contacts/verification';

// Only checkers with a setting are used. With none, everything else still works.
export const configuredVerifiers = (settings: Record<string, string | undefined>): EmailVerifier[] => [
  ...(settings.REACHER_URL ? [reacherVerifier({ url: settings.REACHER_URL, secret: settings.REACHER_SECRET })] : []),
  ...(settings.HUNTER_API_KEY ? [hunterVerifier({ apiKey: settings.HUNTER_API_KEY })] : []),
];
