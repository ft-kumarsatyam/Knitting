// Whether a draft may still change. The screens use this too, and they are built for the browser,
// so this file must import nothing that needs Node (draft.ts does).

// Once the sender is sending or has finished with a message, its text is history.
export const EDITABLE_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED'];

// A Gmail id or a sent time means it may have gone out, whatever the status copy says.
export const SENT_MARKS = { sentAt: true, gmailMessageId: true, gmailThreadId: true };

export const isEditable = (message: any) =>
  EDITABLE_STATUSES.includes(message.senderStatus ?? 'DRAFT') &&
  !Object.keys(SENT_MARKS).some((mark) => message[mark]);

export const NOT_EDITABLE =
  'This draft can no longer be changed here: the sender is sending it or has finished with it. Make a new draft instead.';
