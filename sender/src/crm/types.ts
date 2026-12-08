import type { RecipientOutcome } from '../core/recipient-outcome.ts';
import type { RecipientRef } from './recipient-outcomes.ts';

/** The CRM `senderStatus` select values (uppercase copies of the sender states). */
export type CrmSenderStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'SENDING'
  | 'SENT'
  | 'FAILED'
  | 'UNKNOWN'
  | 'CANCELLED'
  | 'BOUNCED'
  | 'REPLIED';

export type CrmContactMethod = {
  id: string;
  /** The address (the CRM field is `name`). */
  value: string;
  methodType: string;
  verificationState: string;
  /** Where the address came from ("Discovery source"): PATTERN_GUESS, or none at all, is never sent to (CONTRACT 3a). */
  source?: string | null;
  /** Who checked the address ("Verified by" in the CRM). Required to send (CONTRACT 3a). */
  verificationProvider?: string | null;
  /** When it was checked, ISO 8601. Required to send (CONTRACT 3a). */
  verifiedAt?: string | null;
  /** The address the check actually ran on; must equal the recipient (CONTRACT 3a). */
  verifiedAddress?: string | null;
  verificationReason?: string | null;
  /** The person the contact method belongs to (M3: opt-outs and bounces are matched by person too). */
  personId?: string | null;
};

/** An `outreachMessage` record as the sender needs it (CONTRACT section 3). */
export type CrmDraft = {
  id: string;
  subject: string;
  body: string;
  draftVersion: number;
  contactMethod: CrmContactMethod | null;
  pipelineEntryId: string | null;
  /** Display only, from contactMethod.person. The sender key reads only id, outcome and person of pipeline entries, and no companies. */
  personName?: string | null;
  factsUsed: string | null;
  evidence: string | null;
  promptVersion: string | null;
  model: string | null;
  /** Read-only copy written by the sender. Never used to decide anything. */
  senderStatus: string | null;
};

/** The read-only copies the sender writes back. */
export type CrmStatusUpdate = {
  senderStatus: CrmSenderStatus;
  sentAt: string | null;
  gmailMessageId: string | null;
  gmailThreadId: string | null;
};

/**
 * How the sender reads the CRM. The CRM never calls the sender.
 * Any thrown error means "CRM unreachable": no send.
 */
export interface CrmClient {
  readonly kind: 'memory' | 'file' | 'twenty';
  listDrafts(): Promise<CrmDraft[]>;
  getDraft(id: string): Promise<CrmDraft | null>;
  writeStatus(id: string, update: CrmStatusUpdate): Promise<void>;
  /**
   * Pipeline entries with outcome OPT_OUT or BOUNCED for this recipient: the draft's own entry,
   * the person's entries, and entries of any contact method with the same address under the
   * sender's variant rule (review finding M3). Any thrown error means unreachable: no approval, no send.
   */
  blockingOutcomes(recipient: RecipientRef): Promise<RecipientOutcome[]>;
}

export class CrmUnavailableError extends Error {
  constructor(message = 'The CRM could not be reached.') {
    super(message);
    this.name = 'CrmUnavailableError';
  }
}
