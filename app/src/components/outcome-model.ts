// Outcomes recorded by hand on a pipeline entry (master plan 6.10). The owner sets the native
// Outcome field; this module only reads it, so nothing here can write, approve or send.
import { type SenderUrl } from 'src/components/sender-url';
import { type StatusDisplay } from 'src/components/ui';

type QueryClient = { query: (selection: any) => Promise<any> };

export const OUTCOME_VALUES = [
  'POSITIVE_REPLY',
  'NEUTRAL_REPLY',
  'REJECTION',
  'REFERRAL',
  'INTERVIEW',
  'NO_RESPONSE',
  'BOUNCED',
  'OPT_OUT',
] as const;

export type OutcomeValue = (typeof OUTCOME_VALUES)[number] | 'NONE';

// Words match the field's option labels. Glyphs repeat the word for sighted readers only.
export const OUTCOME_DISPLAY: Record<OutcomeValue, StatusDisplay> = {
  NONE: { word: 'Not recorded', glyph: '–', tone: 'gray' },
  POSITIVE_REPLY: { word: 'Positive reply', glyph: '↩', tone: 'green' },
  NEUTRAL_REPLY: { word: 'Neutral reply', glyph: '↩', tone: 'gray' },
  REJECTION: { word: 'Rejection', glyph: '✕', tone: 'gray' },
  REFERRAL: { word: 'Referral', glyph: '→', tone: 'turquoise' },
  INTERVIEW: { word: 'Interview', glyph: '★', tone: 'green' },
  NO_RESPONSE: { word: 'No response', glyph: '…', tone: 'gray' },
  BOUNCED: { word: 'Bounced', glyph: '⚠︎', tone: 'red' },
  OPT_OUT: { word: 'Opt out', glyph: '⊘', tone: 'red' },
};

// Outcomes that mean the person answered. Analytics counts these as replies.
export const REPLY_OUTCOMES: readonly OutcomeValue[] = ['POSITIVE_REPLY', 'NEUTRAL_REPLY', 'REJECTION', 'REFERRAL', 'INTERVIEW'];

const SENT_STATUSES = new Set(['SENT', 'REPLIED', 'BOUNCED']);

export const toOutcome = (value: unknown): OutcomeValue =>
  typeof value === 'string' && value in OUTCOME_DISPLAY ? (value as OutcomeValue) : 'NONE';

export type OutcomeEntry = { id: string; name: string | null; outcome: OutcomeValue };

export type OutcomeSnapshot = {
  // Missing when a draft has no pipeline entry, or the entry was deleted.
  entry?: OutcomeEntry;
  addresses: string[];
  // Sender copies on the messages involved.
  sent: boolean;
  senderBounced: boolean;
};

export type SuppressionNotice = {
  title: string;
  text: string;
  addresses: string[];
  reasonWord: 'Opt-out' | 'Bounce';
  senderBounced: boolean;
  link?: string;
  linkProblem?: string;
};

export type OutcomeModel = {
  status: StatusDisplay;
  // What to tell the owner about recording or changing the outcome.
  hint: string;
  actionLabel: string;
  notice?: SuppressionNotice;
  entryId?: string;
};

export const OUTCOME_TEXT = {
  noEntry: 'This draft has no pipeline entry, so an outcome cannot be recorded for it. Choose one in the Pipeline entry field below.',
  notSent: 'Not sent yet. Record the outcome after the email is sent.',
  record: 'Record the outcome in the Outcome field of the pipeline entry.',
  change: 'To change it, use the Outcome field of the pipeline entry.',
  recordHere: 'Record the outcome in the Outcome field below.',
  changeHere: 'To change it, use the Outcome field below.',
  footnote: 'Recording an outcome never sends, approves or follows up on anything.',
  recordAction: 'Record outcome',
  changeAction: 'Change outcome',
  notFound: 'This record was not found. It may have been deleted.',
  missingSenderUrl: 'The sender address is not set, so the link to the suppression list is missing. Add SENDER_URL to the Knitting app settings.',
  invalidSenderUrl: 'The sender address in the Knitting app settings is not a web address, so the link to the suppression list is missing.',
};

export const suppressionListUrl = (senderUrl: string) => `${senderUrl}/suppression`;

const noticeFor = (snapshot: OutcomeSnapshot, senderUrl: SenderUrl): SuppressionNotice | undefined => {
  const outcome = snapshot.entry?.outcome;

  if (outcome !== 'OPT_OUT' && outcome !== 'BOUNCED') return undefined;

  const isOptOut = outcome === 'OPT_OUT';
  const who =
    snapshot.addresses.length === 0 ? 'this contact' : snapshot.addresses.length === 1 ? snapshot.addresses[0] : 'this address';

  return {
    title: isOptOut
      ? 'Opt out: add the address to the suppression list in the sender.'
      : 'Bounced: add the address to the suppression list in the sender.',
    text:
      `Knitting cannot do this for you. While this outcome is recorded here, the sender refuses to email ${who}, but changing or deleting the record lifts that. Only the suppression list blocks the address for good. ` +
      `Open the suppression list, enter the address, choose the reason ${isOptOut ? 'Opt-out' : 'Bounce'} and press Add to suppression list.`,
    addresses: snapshot.addresses,
    reasonWord: isOptOut ? 'Opt-out' : 'Bounce',
    senderBounced: snapshot.senderBounced,
    ...(senderUrl.kind === 'ok'
      ? { link: suppressionListUrl(senderUrl.url) }
      : { linkProblem: senderUrl.kind === 'missing' ? OUTCOME_TEXT.missingSenderUrl : OUTCOME_TEXT.invalidSenderUrl }),
  };
};

export const describeOutcome = (snapshot: OutcomeSnapshot, senderUrl: SenderUrl, onEntryPage: boolean): OutcomeModel => {
  const { entry } = snapshot;

  if (!entry) return { status: OUTCOME_DISPLAY.NONE, hint: OUTCOME_TEXT.noEntry, actionLabel: OUTCOME_TEXT.recordAction };

  const recorded = entry.outcome !== 'NONE';
  const hint = recorded
    ? onEntryPage
      ? OUTCOME_TEXT.changeHere
      : OUTCOME_TEXT.change
    : !snapshot.sent
      ? OUTCOME_TEXT.notSent
      : onEntryPage
        ? OUTCOME_TEXT.recordHere
        : OUTCOME_TEXT.record;

  return {
    status: OUTCOME_DISPLAY[entry.outcome],
    hint,
    actionLabel: recorded ? OUTCOME_TEXT.changeAction : OUTCOME_TEXT.recordAction,
    notice: noticeFor(snapshot, senderUrl),
    entryId: entry.id,
  };
};

const readEntry = async (client: QueryClient, entryId: string): Promise<OutcomeEntry | undefined> => {
  const record = (
    await client.query({
      campaignContact: {
        __args: { filter: { id: { eq: entryId } } },
        id: true,
        name: true,
        outcome: true,
      },
    })
  )?.campaignContact;

  if (!record?.id) return undefined;

  return { id: record.id, name: record.name ?? null, outcome: toOutcome(record.outcome) };
};

const MESSAGES_PER_ENTRY = 20;

const readAddresses = async (client: QueryClient, contactMethodIds: string[]): Promise<string[]> => {
  const ids = [...new Set(contactMethodIds.filter((id) => typeof id === 'string' && id))];

  if (ids.length === 0) return [];

  const result = await client.query({
    contactMethods: {
      __args: { first: MESSAGES_PER_ENTRY, filter: { id: { in: ids } } },
      edges: { node: { id: true, name: true } },
    },
  });

  return [
    ...new Set(
      (result?.contactMethods?.edges ?? [])
        .map((edge: { node: { name?: string | null } }) => edge.node.name?.trim())
        .filter((name: string | undefined): name is string => Boolean(name)),
    ),
  ] as string[];
};

// For the widget on a draft: that draft's address and sender copy, plus its pipeline entry's outcome.
export const fetchDraftOutcome = async (client: QueryClient, draftId: string): Promise<OutcomeSnapshot | undefined> => {
  const draft = (
    await client.query({
      outreachMessage: {
        __args: { filter: { id: { eq: draftId } } },
        id: true,
        senderStatus: true,
        pipelineEntryId: true,
        contactMethodId: true,
      },
    })
  )?.outreachMessage;

  if (!draft?.id) return undefined;

  const entry = draft.pipelineEntryId ? await readEntry(client, draft.pipelineEntryId) : undefined;
  const needsAddress = entry?.outcome === 'OPT_OUT' || entry?.outcome === 'BOUNCED';

  return {
    entry,
    addresses: needsAddress && draft.contactMethodId ? await readAddresses(client, [draft.contactMethodId]) : [],
    sent: SENT_STATUSES.has(draft.senderStatus),
    senderBounced: draft.senderStatus === 'BOUNCED',
  };
};

// For the widget on a pipeline entry: its outcome, plus the addresses of its drafts.
export const fetchEntryOutcome = async (client: QueryClient, entryId: string): Promise<OutcomeSnapshot | undefined> => {
  const entry = await readEntry(client, entryId);

  if (!entry) return undefined;

  const messages: { senderStatus?: string; contactMethodId?: string }[] = (
    (
      await client.query({
        outreachMessages: {
          __args: { first: MESSAGES_PER_ENTRY, filter: { pipelineEntryId: { eq: entryId } } },
          edges: { node: { id: true, senderStatus: true, contactMethodId: true } },
        },
      })
    )?.outreachMessages?.edges ?? []
  ).map((edge: { node: object }) => edge.node);
  const needsAddress = entry.outcome === 'OPT_OUT' || entry.outcome === 'BOUNCED';
  const sentMessages = messages.filter((message) => SENT_STATUSES.has(message.senderStatus ?? ''));

  return {
    entry,
    // The addresses that were emailed; if none was sent yet, every draft's address.
    addresses: needsAddress
      ? await readAddresses(client, (sentMessages.length > 0 ? sentMessages : messages).map((message) => message.contactMethodId ?? ''))
      : [],
    sent: sentMessages.length > 0,
    senderBounced: messages.some((message) => message.senderStatus === 'BOUNCED'),
  };
};
