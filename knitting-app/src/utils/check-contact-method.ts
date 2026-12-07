export type ContactMethodValues = {
  name?: string | null;
  methodType?: string | null;
  source?: string | null;
  verificationState?: string | null;
  verificationProvider?: string | null;
  verifiedAt?: string | null;
};

const normalizeAddress = (value: string, methodType?: string | null) =>
  methodType === 'PROFILE_LINK'
    ? value.trim().replace(/\/+$/, '')
    : value.trim().toLowerCase();

// Returns only what must change, so the update it triggers settles after one pass.
export const getContactMethodCorrections = (record: ContactMethodValues) => {
  const corrections: Partial<ContactMethodValues> = {};

  if (record.name) {
    const normalized = normalizeAddress(record.name, record.methodType);

    if (normalized !== record.name) {
      corrections.name = normalized;
    }
  }

  const isUnsupportedValid =
    record.verificationState === 'VALID' &&
    (record.source === 'PATTERN_GUESS' ||
      !record.verificationProvider?.trim() ||
      !record.verifiedAt);

  if (isUnsupportedValid) {
    corrections.verificationState = 'UNVERIFIED';
  }

  return corrections;
};
