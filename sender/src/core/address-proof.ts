// CONTRACT section 3a: when an address may be sent to. The CRM label alone is not enough.
// Checked at approve, on the send confirmation and inside the send checks, each time on a
// fresh read of the CRM contact method.
import { verificationWord } from '../web/format.ts';
import { normalizeAddress } from './content-hash.ts';

/** What the CRM contact method says about the address (field names as in the CRM). */
export type AddressEvidence = {
  verificationState?: string | null;
  /** Where the address came from (CRM "Discovery source"). */
  source?: string | null;
  verificationProvider?: string | null;
  verifiedAt?: Date | string | null;
  /** The address the check was actually run on. */
  verifiedAddress?: string | null;
};

/** In contract order: the first rule that fails is reported. */
export type AddressProblem = 'not_valid' | 'guessed' | 'no_check_record' | 'address_not_checked';

export const PATTERN_GUESS = 'PATTERN_GUESS';

const filled = (value: string | null | undefined): value is string => typeof value === 'string' && value.trim() !== '';

const isDate = (value: Date | string | null | undefined): boolean => {
  if (value === null || value === undefined || value === '') return false;

  return !Number.isNaN((value instanceof Date ? value : new Date(value)).getTime());
};

/** True when the origin is a pattern guess or nobody stated it (an unstated origin is treated as a guess). */
export const isGuessed = (source: string | null | undefined): boolean => !filled(source) || source.trim().toUpperCase() === PATTERN_GUESS;

/** Null when the address may be sent to; otherwise the first rule that fails. */
export const addressProblem = (evidence: AddressEvidence, recipient: string): AddressProblem | null => {
  if (evidence.verificationState !== 'VALID') return 'not_valid';
  if (isGuessed(evidence.source)) return 'guessed';
  if (!filled(evidence.verificationProvider) || !isDate(evidence.verifiedAt)) return 'no_check_record';
  if (!filled(evidence.verifiedAddress) || normalizeAddress(evidence.verifiedAddress) !== normalizeAddress(recipient)) {
    return 'address_not_checked';
  }

  return null;
};

/** One sentence the owner can act on. */
export const addressProblemText = (problem: AddressProblem, evidence: AddressEvidence, recipient: string): string => {
  switch (problem) {
    case 'not_valid':
      return `The address is ${verificationWord(evidence.verificationState ?? 'UNKNOWN').word}, not Valid. Verify it in Knitting first.`;
    case 'guessed':
      return filled(evidence.source)
        ? 'The address is a pattern guess. A guessed address is never sent to, even when a check says Valid. Find the address on a public page or get it from the person, then record where it came from in Knitting.'
        : 'Knitting does not say where the address came from, so it counts as a guess. Set its discovery source in Knitting.';
    case 'no_check_record':
      return 'Knitting says Valid but has no record of who checked it and when. Check the address again in Knitting.';
    case 'address_not_checked':
      return filled(evidence.verifiedAddress) && normalizeAddress(evidence.verifiedAddress) !== normalizeAddress(recipient)
        ? `The check in Knitting was for ${normalizeAddress(evidence.verifiedAddress)}, not this address. Check this exact address again in Knitting.`
        : 'Knitting has no record of which address was checked. Check this exact address again in Knitting.';
  }
};

/** Short form for the history list: "Approval withdrawn: …". */
export const addressProblemShort = (problem: string | undefined): string => {
  switch (problem) {
    case 'guessed':
      return 'the address counts as a guess';
    case 'no_check_record':
      return 'no record of who checked the address and when';
    case 'address_not_checked':
      return 'the check was not for this exact address';
    default:
      return 'the address is no longer Valid';
  }
};

/** A snapshot or a stored message, which keep the CRM fields under these names. */
export type AddressRecord = {
  toAddress: string;
  contactVerification: string;
  contactSource: string | null;
  contactVerificationProvider: string | null;
  contactVerifiedAt: Date | null;
  contactVerifiedAddress: string | null;
};

export const evidenceOf = (record: AddressRecord): AddressEvidence => ({
  verificationState: record.contactVerification,
  source: record.contactSource,
  verificationProvider: record.contactVerificationProvider,
  verifiedAt: record.contactVerifiedAt,
  verifiedAddress: record.contactVerifiedAddress,
});

export const recordAddressProblem = (record: AddressRecord): AddressProblem | null => addressProblem(evidenceOf(record), record.toAddress);

export const recordAddressProblemText = (record: AddressRecord): string | null => {
  const problem = recordAddressProblem(record);

  return problem ? addressProblemText(problem, evidenceOf(record), record.toAddress) : null;
};
