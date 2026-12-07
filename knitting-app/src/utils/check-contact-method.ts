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
  verifiedAddress?: string | null;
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
  'verifiedAddress',
] as const;

const hasValue = (value: unknown) => value !== null && value !== undefined && value !== '';

// A different address, not merely other capitals or spaces around it.
const isAnotherAddress = (record: ContactMethodValues, before: ContactMethodValues) => {
  const comparable = (name?: string | null) => normalizeAddress(name ?? '', record.methodType).toLowerCase();

  return comparable(record.name) !== comparable(before.name);
};

// As the sender compares them: trimmed and lowercased.
const comparableEmail = (value?: string | null) => (value ?? '').trim().toLowerCase();

const isNewCheckTime = (record: ContactMethodValues, before: ContactMethodValues) =>
  Boolean(record.verifiedAt) && Date.parse(record.verifiedAt!) !== Date.parse(before.verifiedAt ?? '');

const isBacked = (record: ContactMethodValues) =>
  Boolean(record.verificationProvider?.trim()) && Boolean(record.verifiedAt);

const namesAnotherAddress = (record: ContactMethodValues) =>
  Boolean(record.verifiedAddress?.trim()) && comparableEmail(record.verifiedAddress) !== comparableEmail(record.name);

// A checker may write a new address and its result in one update. That carries a new check
// time and says that the new address is the one checked.
const isCheckOfNewAddress = (record: ContactMethodValues, before: ContactMethodValues) =>
  isBacked(record) &&
  isNewCheckTime(record, before) &&
  Boolean(record.verifiedAddress?.trim()) &&
  !namesAnotherAddress(record) &&
  comparableEmail(record.verifiedAddress) !== comparableEmail(before.verifiedAddress);

// Returns only what must change, so the update it triggers settles after one pass.
// "before" is the record as it was, and is only there after an update.
export const getContactMethodCorrections = (record: ContactMethodValues, before?: ContactMethodValues) => {
  const corrections: { -readonly [Field in keyof ContactMethodValues]?: ContactMethodValues[Field] } = {};
  const isEmail = record.methodType !== 'PROFILE_LINK';
  const addressChanged = before !== undefined && isAnotherAddress(record, before);

  if (record.name) {
    const normalized = normalizeAddress(record.name, record.methodType);

    if (normalized !== record.name) {
      corrections.name = normalized;
    }
  }

  const isAboutAnotherAddress =
    (addressChanged && !isCheckOfNewAddress(record, before!)) || (isEmail && namesAnotherAddress(record));

  if (isAboutAnotherAddress) {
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

  // A check recorded by hand: this update entered the check time or set Valid, and left the
  // address alone. Any other edit fills nothing, so an old result is never vouched for by accident.
  const recordsCheck =
    before !== undefined &&
    !addressChanged &&
    (isNewCheckTime(record, before) || (record.verificationState === 'VALID' && before.verificationState !== 'VALID'));
  const checked = comparableEmail(record.verifiedAddress);

  if (isEmail && checked && checked !== record.verifiedAddress) {
    corrections.verifiedAddress = checked;
  } else if (isEmail && !checked && recordsCheck && isBacked(record) && comparableEmail(record.name)) {
    corrections.verifiedAddress = comparableEmail(record.name);
  }

  const isUnsupportedValid =
    record.verificationState === 'VALID' &&
    (record.source === 'PATTERN_GUESS' ||
      !isBacked(record) ||
      // A new record: nothing fills the checked address for it.
      (before === undefined && isEmail && !checked));

  if (isUnsupportedValid) {
    corrections.verificationState = 'UNVERIFIED';
  }

  return corrections;
};
