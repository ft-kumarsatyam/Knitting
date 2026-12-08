// What an address may be called after checking it. Only VALID can ever be sent to, so every
// doubt moves away from VALID. The sender checks again at send time.
import { initialVerificationState, isEmailSyntax, normalizeEmail } from 'src/contacts/address';
import { type CrmClient, updateRecord } from 'src/discovery/crm';
import { cleanLine } from 'src/discovery/text';

export const VERIFICATION_STATES = [
  'UNVERIFIED',
  'VALID',
  'INVALID',
  'RISKY',
  'CATCH_ALL',
  'UNKNOWN',
  'ROLE_BASED',
  'DISPOSABLE',
] as const;

export type VerificationState = (typeof VERIFICATION_STATES)[number];

export type VerificationOutcome = {
  provider: string;
  state: Exclude<VerificationState, 'UNVERIFIED'>;
  reason: string;
  // 0 to 100, only when the checker gives one.
  confidence?: number;
  checkedAt: string;
};

export type EmailVerifier = {
  name: string;
  verify: (address: string) => Promise<VerificationOutcome>;
};

export type Decision = {
  state: VerificationState;
  provider: string;
  reason: string;
  confidence?: number;
  verifiedAt: string;
};

// Strongest reason first.
const NOT_VALID_ORDER = ['DISPOSABLE', 'CATCH_ALL', 'ROLE_BASED', 'RISKY', 'UNKNOWN'] as const;

const combine = (outcomes: VerificationOutcome[]): { state: VerificationState; conflict: boolean } => {
  const states = new Set(outcomes.map(({ state }) => state));

  if (states.size === 1) return { state: outcomes[0].state, conflict: false };

  if (states.has('INVALID')) {
    // "Could not tell" does not contradict "invalid"; anything else does.
    const onlyUnsure = [...states].every((state) => state === 'INVALID' || state === 'UNKNOWN');

    return onlyUnsure ? { state: 'INVALID', conflict: false } : { state: 'UNKNOWN', conflict: true };
  }

  if (states.has('VALID')) {
    return { state: states.has('UNKNOWN') ? 'UNKNOWN' : 'RISKY', conflict: true };
  }

  return { state: NOT_VALID_ORDER.find((state) => states.has(state))!, conflict: false };
};

export const decideVerification = (
  address: string,
  source: string | null | undefined,
  outcomes: VerificationOutcome[],
): Decision | undefined => {
  if (outcomes.length === 0) return undefined;

  const combined = combine(outcomes);
  let state = combined.state;
  const reasons = outcomes.map(({ provider, reason }) => `${provider}: ${reason}`);

  if (combined.conflict) reasons.unshift('The checks disagree. Look into it by hand.');

  if (state === 'VALID') {
    const local = initialVerificationState(address);

    if (source === 'PATTERN_GUESS') {
      state = 'RISKY';
      reasons.unshift('A guessed address is never Valid: a mailbox answering does not show whose it is.');
    } else if (local !== 'UNVERIFIED') {
      state = local;
    } else if (!isEmailSyntax(address)) {
      state = 'INVALID';
    }
  }

  const confidences = outcomes.flatMap(({ confidence }) => (confidence === undefined ? [] : [confidence]));

  return {
    state,
    provider: [...new Set(outcomes.map(({ provider }) => provider))].join(', '),
    reason: cleanLine(reasons.join(' '), 500),
    confidence: confidences.length > 0 ? Math.min(...confidences) : undefined,
    verifiedAt: outcomes.map(({ checkedAt }) => checkedAt).sort().at(-1)!,
  };
};

export type VerifyResult = {
  state: VerificationState;
  reason: string;
  // One line per checker that could not answer.
  errors: string[];
};

const CHANGED_MEANWHILE = 'The address changed while it was being checked, so nothing was saved. Check it again.';

const readContactMethod = async (client: CrmClient, id: string) => {
  const { contactMethod } = await client.query({
    contactMethod: {
      __args: { filter: { id: { eq: id } } },
      name: true,
      methodType: true,
      source: true,
      verificationState: true,
      verificationProvider: true,
      verificationReason: true,
      verifiedAt: true,
    },
  });

  if (!contactMethod) throw new Error('That contact method no longer exists.');
  if (contactMethod.methodType === 'PROFILE_LINK') throw new Error('Only email addresses can be checked.');

  return contactMethod;
};

const asItStands = (contactMethod: any): { state: VerificationState; reason: string } => ({
  state: contactMethod.verificationState ?? 'UNVERIFIED',
  reason: contactMethod.verificationReason ?? '',
});

export const verifyContactMethod = async (
  client: CrmClient,
  contactMethodId: string,
  verifiers: EmailVerifier[],
  now: Date,
): Promise<VerifyResult> => {
  const asked = await readContactMethod(client, contactMethodId);
  const address = normalizeEmail(asked.name ?? '');

  if (verifiers.length === 0) {
    return { ...asItStands(asked), errors: ['No address checker is set up.'] };
  }

  const outcomes: VerificationOutcome[] = [];
  const errors: string[] = [];

  for (const verifier of verifiers) {
    try {
      outcomes.push(await verifier.verify(address));
    } catch (error) {
      errors.push(`${verifier.name}: ${error instanceof Error ? error.message : 'failed'}`);
    }
  }

  if (outcomes.length === 0) return { ...asItStands(asked), errors };

  // A check can take a while. The answers are about the address that was asked about, so
  // they say nothing about the record if it holds another one by now.
  const contactMethod = await readContactMethod(client, contactMethodId);

  if (normalizeEmail(contactMethod.name ?? '') !== address) {
    return { ...asItStands(contactMethod), errors: [...errors, CHANGED_MEANWHILE] };
  }

  const current: VerificationState = contactMethod.verificationState ?? 'UNVERIFIED';
  // An earlier answer from someone else, including the owner, can still conflict with this one.
  const earlier = contactMethod.verificationProvider?.trim();

  if (
    earlier &&
    contactMethod.verifiedAt &&
    current !== 'UNVERIFIED' &&
    !earlier.split(', ').some((name: string) => outcomes.some(({ provider }) => provider === name))
  ) {
    outcomes.push({ provider: earlier, state: current, reason: 'earlier result', checkedAt: contactMethod.verifiedAt });
  }

  const decision = decideVerification(address, contactMethod.source, outcomes)!;

  await updateRecord(client, 'contactMethod', contactMethodId, {
    verificationState: decision.state,
    verificationProvider: decision.provider,
    verificationReason: decision.reason,
    verifiedAt: decision.verifiedAt,
    verifiedAddress: address,
    lastCheckedAt: now.toISOString(),
    ...(decision.confidence === undefined ? {} : { confidence: decision.confidence }),
  });

  return { state: decision.state, reason: decision.reason, errors };
};
