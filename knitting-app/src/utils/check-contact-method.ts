export type ContactMethodValues = {
  name?: string | null;
  methodType?: string | null;
  source?: string | null;
  verificationState?: string | null;
  verificationProvider?: string | null;
  verifiedAt?: string | null;
  verificationReason?: string | null;
  confidence?: number | null;
  lastCheckedAt?: string | null;
};

const normalizeAddress = (value: string, methodType?: string | null) =>
  methodType === 'PROFILE_LINK'
    ? value.trim().replace(/\/+$/, '')
    : value.trim().toLowerCase();

// What a verification says about one address and cannot say about another.
const VERIFICATION_RECORD = [
  'verificationProvider',
  'verifiedAt',
  'verificationReason',
  'confidence',
  'lastCheckedAt',
] as const;

const hasValue = (value: unknown) => value !== null && value !== undefined && value !== '';

// A different address, not merely other capitals or spaces around it.
const isAnotherAddress = (record: ContactMethodValues, before: ContactMethodValues) => {
  const comparable = (name?: string | null) => normalizeAddress(name ?? '', record.methodType).toLowerCase();

  return comparable(record.name) !== comparable(before.name);
};

// A checker may write a new address and its result in one update: that carries a new check time.
const isCheckedNow = (record: ContactMethodValues, before: ContactMethodValues) =>
  Boolean(record.verificationProvider?.trim()) &&
  Boolean(record.verifiedAt) &&
  Date.parse(record.verifiedAt!) !== Date.parse(before.verifiedAt ?? '');

// Returns only what must change, so the update it triggers settles after one pass.
// "before" is the record as it was, and is only there after an update.
export const getContactMethodCorrections = (record: ContactMethodValues, before?: ContactMethodValues) => {
  const corrections: { -readonly [Field in keyof ContactMethodValues]?: ContactMethodValues[Field] } = {};

  if (record.name) {
    const normalized = normalizeAddress(record.name, record.methodType);

    if (normalized !== record.name) {
      corrections.name = normalized;
    }
  }

  if (before && isAnotherAddress(record, before) && !isCheckedNow(record, before)) {
    if (record.verificationState && record.verificationState !== 'UNVERIFIED') {
      corrections.verificationState = 'UNVERIFIED';
    }

    for (const field of VERIFICATION_RECORD) {
      if (hasValue(record[field])) {
        corrections[field] = null;
      }
    }

    return corrections;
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
