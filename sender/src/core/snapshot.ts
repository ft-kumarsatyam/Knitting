import type { CrmDraft } from '../crm/types.ts';
import type { RecipientRef } from '../crm/recipient-outcomes.ts';
import { isSingleAddress } from '../gmail/mime.ts';
import type { AttachmentRef } from './attachment.ts';
import { contentHash, normalizeAddress, normalizeLineEndings } from './content-hash.ts';
import { SenderError } from './errors.ts';
import { pickRecipientOutcome, type BlockingOutcome, type OutcomeMatch, type RecipientOutcome } from './recipient-outcome.ts';

/** What the sender stores when the owner opens a draft, and compares again at Send. */
export type Snapshot = {
  fromAddress: string;
  toAddress: string;
  subject: string;
  body: string;
  contactMethodId: string;
  draftVersion: number;
  /**
   * The PDF the owner attached in the sender (never from the CRM). Part of the content hash. The sender
   * always passes the message's current file, so a fresh read of the CRM is compared like for like.
   */
  attachment: AttachmentRef | null;
  contentHash: string;
  contactVerification: string;
  /** From the CRM contact method; not part of the content hash. Checked against CONTRACT 3a (core/address-proof.ts). */
  contactSource: string | null;
  contactVerificationProvider: string | null;
  contactVerifiedAt: Date | null;
  contactVerifiedAddress: string | null;
  /** Display only. */
  contactVerificationReason: string | null;
  /**
   * M3: an opt-out or bounce recorded on a pipeline entry for this recipient, from the same fresh
   * read (null when none). Set by withRecipientOutcome; not part of the content hash.
   */
  recipientOutcome: BlockingOutcome | null;
  recipientOutcomeEntryId: string | null;
  recipientOutcomeMatch: OutcomeMatch | null;
  pipelineEntryId: string | null;
  personName: string | null;
  factsUsed: string | null;
  evidence: string | null;
  promptVersion: string | null;
  model: string | null;
};

const MAX_SUBJECT = 998;

const shortText = (value: string | null | undefined, max: number): string | null => {
  const trimmed = (value ?? '').trim();

  return trimmed ? trimmed.slice(0, max) : null;
};

const isoDate = (value: string | null | undefined): Date | null => {
  if (!value) return null;
  const at = new Date(value);

  return Number.isNaN(at.getTime()) ? null : at;
};
const MAX_BODY = 100_000;

/**
 * Builds the snapshot from a CRM draft. Refuses drafts that cannot be represented
 * safely (no email contact, a multi-line subject). The verification record is stored,
 * not judged, here: a draft to an unproven address can be opened and read, but approve,
 * the send confirmation and Send each refuse it (CONTRACT 3a).
 */
export const buildSnapshot = (draft: CrmDraft, fromAddress: string, attachment: AttachmentRef | null = null): Snapshot => {
  const contact = draft.contactMethod;

  if (!contact) throw new SenderError('invalid_draft', 'This draft has no contact method.');
  if (contact.methodType !== 'EMAIL') throw new SenderError('invalid_draft', 'The contact method is not an email address.');

  const toAddress = normalizeAddress(contact.value ?? '');

  if (!isSingleAddress(toAddress)) {
    throw new SenderError('invalid_draft', 'The contact method is not a single email address.');
  }

  const subject = normalizeLineEndings(draft.subject ?? '');
  const body = normalizeLineEndings(draft.body ?? '');

  if (/[\n\0]/.test(subject)) throw new SenderError('invalid_draft', 'The subject must be a single line.');
  if (subject.length > MAX_SUBJECT || body.length > MAX_BODY) {
    throw new SenderError('invalid_draft', 'The subject or body is too long.');
  }

  if (!Number.isSafeInteger(draft.draftVersion) || draft.draftVersion < 0) {
    throw new SenderError('invalid_draft', 'The draft version is not a whole number.');
  }

  return {
    fromAddress,
    toAddress,
    subject,
    body,
    contactMethodId: contact.id,
    draftVersion: draft.draftVersion,
    attachment,
    contentHash: contentHash({
      from: fromAddress,
      to: toAddress,
      subject,
      body,
      contactMethodId: contact.id,
      draftVersion: draft.draftVersion,
      attachment,
    }),
    contactVerification: contact.verificationState ?? 'UNKNOWN',
    contactSource: shortText(contact.source, 50),
    contactVerificationProvider: shortText(contact.verificationProvider, 200),
    contactVerifiedAt: isoDate(contact.verifiedAt),
    contactVerifiedAddress: shortText(contact.verifiedAddress, 320)?.toLowerCase() ?? null,
    contactVerificationReason: shortText(contact.verificationReason, 500),
    recipientOutcome: null,
    recipientOutcomeEntryId: null,
    recipientOutcomeMatch: null,
    pipelineEntryId: draft.pipelineEntryId ?? null,
    personName: draft.personName ?? null,
    factsUsed: draft.factsUsed ?? null,
    evidence: draft.evidence ?? null,
    promptVersion: draft.promptVersion ?? null,
    model: draft.model ?? null,
  };
};

/** The snapshot with this file (or none), and the content hash recomputed to cover it. */
export const withAttachment = (snapshot: Snapshot, attachment: AttachmentRef | null): Snapshot => ({
  ...snapshot,
  attachment,
  contentHash: contentHash({
    from: snapshot.fromAddress,
    to: snapshot.toAddress,
    subject: snapshot.subject,
    body: snapshot.body,
    contactMethodId: snapshot.contactMethodId,
    draftVersion: snapshot.draftVersion,
    attachment,
  }),
});

/** Who the draft is to, for the CRM opt-out and bounce lookup (M3). */
export const recipientOf = (draft: CrmDraft, snapshot: Snapshot): RecipientRef => ({
  address: snapshot.toAddress,
  contactMethodId: snapshot.contactMethodId,
  personId: draft.contactMethod?.personId ?? null,
  pipelineEntryId: draft.pipelineEntryId ?? null,
});

/** The snapshot with the opt-out or bounce found on the same fresh read (or none). */
export const withRecipientOutcome = (snapshot: Snapshot, outcomes: RecipientOutcome[]): Snapshot => {
  const picked = pickRecipientOutcome(outcomes);

  return {
    ...snapshot,
    recipientOutcome: picked?.outcome ?? null,
    recipientOutcomeEntryId: picked ? picked.entryId.slice(0, 100) : null,
    recipientOutcomeMatch: picked?.match ?? null,
  };
};
