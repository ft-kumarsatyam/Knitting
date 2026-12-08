export type SenderErrorCode =
  | 'not_found'
  | 'invalid_state'
  | 'invalid_input'
  | 'invalid_draft'
  | 'hash_mismatch'
  | 'crm_unreachable'
  /** CONTRACT 3a: the CRM does not show that this exact address was checked. */
  | 'address_not_proven'
  /** M3: an opt-out or bounce is recorded on a CRM pipeline entry for this recipient. */
  | 'recipient_outcome'
  /** The uploaded file is not a PDF the sender will attach (core/attachment.ts). */
  | 'invalid_attachment';

/** An expected refusal. The message is safe to show to the owner. */
export class SenderError extends Error {
  readonly code: SenderErrorCode;

  constructor(code: SenderErrorCode, message: string) {
    super(message);
    this.name = 'SenderError';
    this.code = code;
  }
}
