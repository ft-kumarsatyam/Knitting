import type { CrmDraft } from '../crm/types.ts';
import { isSingleAddress } from '../gmail/mime.ts';
import { contentHash, normalizeAddress, normalizeLineEndings } from './content-hash.ts';
import { SenderError } from './errors.ts';

/** What the sender stores when the owner opens a draft, and compares again at Send. */
export type Snapshot = {
  fromAddress: string;
  toAddress: string;
  subject: string;
  body: string;
  contactMethodId: string;
  draftVersion: number;
  contentHash: string;
  contactVerification: string;
  pipelineEntryId: string | null;
  personName: string | null;
  factsUsed: string | null;
  evidence: string | null;
  promptVersion: string | null;
  model: string | null;
};

const MAX_SUBJECT = 998;
const MAX_BODY = 100_000;

/**
 * Builds the snapshot from a CRM draft. Refuses drafts that cannot be represented
 * safely (no email contact, a multi-line subject). Verification is recorded, not
 * required here: approval sends nothing, and Send refuses anything not VALID.
 */
export const buildSnapshot = (draft: CrmDraft, fromAddress: string): Snapshot => {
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
    contentHash: contentHash({
      from: fromAddress,
      to: toAddress,
      subject,
      body,
      contactMethodId: contact.id,
      draftVersion: draft.draftVersion,
    }),
    contactVerification: contact.verificationState ?? 'UNKNOWN',
    pipelineEntryId: draft.pipelineEntryId ?? null,
    personName: draft.personName ?? null,
    factsUsed: draft.factsUsed ?? null,
    evidence: draft.evidence ?? null,
    promptVersion: draft.promptVersion ?? null,
    model: draft.model ?? null,
  };
};
