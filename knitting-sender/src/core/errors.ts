export type SenderErrorCode =
  | 'not_found'
  | 'invalid_state'
  | 'invalid_input'
  | 'invalid_draft'
  | 'hash_mismatch'
  | 'crm_unreachable';

/** An expected refusal. The message is safe to show to the owner. */
export class SenderError extends Error {
  readonly code: SenderErrorCode;

  constructor(code: SenderErrorCode, message: string) {
    super(message);
    this.name = 'SenderError';
    this.code = code;
  }
}
