import { type CoreApiClient } from 'twenty-client-sdk/core';

import { senderReviewUrl, type SenderUrl } from 'src/components/sender-url';

// Words from DESIGN_SPEC 3.4, the same as the sender shows. Glyphs repeat the word and are hidden from screen readers.
export const SENDER_STATUS_DISPLAY: Record<string, { word: string; glyph: string }> = {
  DRAFT: { word: 'Draft', glyph: '✎' },
  PENDING_APPROVAL: { word: 'Waiting for approval', glyph: '◷' },
  APPROVED: { word: 'Approved', glyph: '✓' },
  SENDING: { word: 'Sending', glyph: '↻' },
  SENT: { word: 'Sent', glyph: '➤' },
  FAILED: { word: 'Not sent', glyph: '✕' },
  UNKNOWN: { word: 'Result unknown', glyph: '⚠︎' },
  REJECTED: { word: 'Rejected', glyph: '✕' },
  CANCELLED: { word: 'Cancelled', glyph: '⊘' },
  BOUNCED: { word: 'Bounced', glyph: '↩' },
  REPLIED: { word: 'Replied', glyph: '↩' },
};

export type DraftRecord = {
  id: string;
  subject: string | null;
  body: string | null;
  senderStatus: string | null;
};

export type ReviewAndSendModel = {
  // Undefined until the sender has opened the draft: its first copy back is Waiting for approval.
  status?: { word: string; glyph: string };
  callout?: { title: string; text?: string };
  reviewUrl?: string;
  blockers: string[];
};

export const REVIEW_AND_SEND_TEXT = {
  notOpened: 'Not opened in the sender yet.',
  copy: 'Copy from the sender.',
  link: 'Review in the sender',
  needsContent: 'Add a subject and body, then review it in the sender.',
  missingSenderUrl: 'The sender address is not set. Add SENDER_URL to the Knitting app settings.',
  invalidSenderUrl: (value: string) =>
    `The sender address “${value}” is not a web address. Fix SENDER_URL in the Knitting app settings.`,
  footnote: 'Approving and sending happen only in the sender. Editing fields here never sends email.',
  inKnitting: 'You can also review it without leaving Knitting: open Approvals in the sidebar.',
};

const isBlank = (value: string | null) => (value ?? '').trim() === '';

export const describeDraft = (draft: DraftRecord, senderUrl: SenderUrl): ReviewAndSendModel => {
  const value = draft.senderStatus ?? 'DRAFT';
  const status = value === 'DRAFT' ? undefined : (SENDER_STATUS_DISPLAY[value] ?? { word: value, glyph: '•' });

  const callout =
    value === 'APPROVED'
      ? { title: 'Approved in the sender.', text: 'Changing the subject or body withdraws that approval.' }
      : value === 'UNKNOWN'
        ? {
            title: 'The send result is unknown.',
            text: 'Open the sender and check Gmail before doing anything else.',
          }
        : undefined;

  const blockers: string[] = [];

  if (isBlank(draft.subject) || isBlank(draft.body)) {
    blockers.push(REVIEW_AND_SEND_TEXT.needsContent);
  }
  if (senderUrl.kind === 'missing') {
    blockers.push(REVIEW_AND_SEND_TEXT.missingSenderUrl);
  }
  if (senderUrl.kind === 'invalid') {
    blockers.push(REVIEW_AND_SEND_TEXT.invalidSenderUrl(senderUrl.value));
  }

  const reviewUrl =
    blockers.length === 0 && senderUrl.kind === 'ok' ? senderReviewUrl(senderUrl.url, draft.id) : undefined;

  return { status, callout, reviewUrl, blockers };
};

export const fetchDraft = async (
  client: Pick<CoreApiClient, 'query'>,
  draftId: string,
): Promise<DraftRecord | undefined> => {
  const result: any = await client.query({
    outreachMessage: {
      __args: { filter: { id: { eq: draftId } } },
      id: true,
      subject: true,
      body: true,
      senderStatus: true,
    },
  } as any);

  const record = result?.outreachMessage;

  if (!record) {
    return undefined;
  }

  return {
    id: record.id,
    subject: record.subject ?? null,
    body: record.body ?? null,
    senderStatus: record.senderStatus ?? null,
  };
};
