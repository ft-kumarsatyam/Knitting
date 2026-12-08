import { type SenderUrl } from 'src/components/sender-url';

// The line above the framed sender on the Approvals page. Text only and links: the CRM never calls the sender.
export const APPROVALS_HEADER_TEXT = {
  lead: 'Approving and sending happen in the Knitting sender, shown below with its own sign-in. Nothing else in Knitting can approve or send.',
  notLoading: 'If the sender below does not load, start it (npm start in the sender folder) or open it in its own tab.',
  ownTab: 'Open the sender in its own tab',
  missing: 'The sender address is not set. Add SENDER_URL to the Knitting app settings.',
  invalid: (value: string) => `The sender address “${value}” is not a web address. Fix SENDER_URL in the Knitting app settings.`,
  mismatch: (framed: string, setting: string) =>
    `This page shows the sender at ${framed}, but the sender address setting is ${setting}. Change SENDER_EMBED_URL in the app and reinstall it, or fix SENDER_URL.`,
};

export type ApprovalsHeaderModel = { ownTabUrl?: string; warning?: string };

export const describeApprovalsHeader = (senderUrl: SenderUrl, embedUrl: string): ApprovalsHeaderModel => {
  if (senderUrl.kind === 'missing') return { warning: APPROVALS_HEADER_TEXT.missing };
  if (senderUrl.kind === 'invalid') return { warning: APPROVALS_HEADER_TEXT.invalid(senderUrl.value) };

  const framed = new URL(embedUrl).origin;
  const setting = new URL(senderUrl.url).origin;

  return {
    ownTabUrl: senderUrl.url,
    ...(framed === setting ? {} : { warning: APPROVALS_HEADER_TEXT.mismatch(framed, setting) }),
  };
};
