/** Mirrors CONTRACT.md section 5. The database table allowed_transition is the enforcing copy. */
export const MESSAGE_STATUSES = [
  'draft',
  'pending_approval',
  'approved',
  'rejected',
  'sending',
  'sent',
  'failed',
  'unknown',
  'cancelled',
  'bounced',
  'replied',
] as const;

export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

export const ALLOWED_TRANSITIONS: ReadonlyArray<[from: MessageStatus, to: MessageStatus, actor: 'owner' | 'system']> = [
  ['draft', 'pending_approval', 'owner'],
  ['pending_approval', 'approved', 'owner'],
  ['pending_approval', 'rejected', 'owner'],
  ['approved', 'sending', 'owner'],
  ['approved', 'pending_approval', 'system'],
  ['sending', 'sent', 'system'],
  ['sending', 'failed', 'system'],
  ['sending', 'unknown', 'system'],
  ['unknown', 'sent', 'owner'],
  ['unknown', 'failed', 'owner'],
  ['draft', 'cancelled', 'owner'],
  ['pending_approval', 'cancelled', 'owner'],
  ['approved', 'cancelled', 'owner'],
  ['sent', 'bounced', 'owner'],
  ['sent', 'replied', 'owner'],
];

export const MONTHLY_CAP = 400;

export const isMessageStatus = (value: string): value is MessageStatus =>
  (MESSAGE_STATUSES as readonly string[]).includes(value);
