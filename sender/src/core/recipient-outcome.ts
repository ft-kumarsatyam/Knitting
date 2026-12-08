// Review finding M3: an opt-out or bounce the owner records as a pipeline entry outcome in the
// CRM stops the sender. Approve, the send confirmation and Send each read it again from the CRM.
// A CRM value can only stop a send here, never allow one (CONTRACT 1 and 3a).

/** The pipeline entry outcomes that stop a send. */
export const BLOCKING_OUTCOMES = ['OPT_OUT', 'BOUNCED'] as const;

export type BlockingOutcome = (typeof BLOCKING_OUTCOMES)[number];

/**
 * How the entry is tied to the recipient: it is the draft's own pipeline entry, it belongs to
 * the recipient person, or it belongs to (or was emailed through) a contact method with the same
 * address under the sender's variant rule (core/address-key.ts).
 */
export type OutcomeMatch = 'draft' | 'person' | 'address';

export type RecipientOutcome = { entryId: string; outcome: BlockingOutcome; match: OutcomeMatch };

export const isBlockingOutcome = (value: unknown): value is BlockingOutcome =>
  typeof value === 'string' && (BLOCKING_OUTCOMES as readonly string[]).includes(value);

const MATCH_ORDER: OutcomeMatch[] = ['draft', 'person', 'address'];

/** The one to report: an opt-out before a bounce, then the closest match. Null when there is none. */
export const pickRecipientOutcome = (outcomes: RecipientOutcome[]): RecipientOutcome | null =>
  [...outcomes].sort(
    (a, b) =>
      BLOCKING_OUTCOMES.indexOf(a.outcome) - BLOCKING_OUTCOMES.indexOf(b.outcome) ||
      MATCH_ORDER.indexOf(a.match) - MATCH_ORDER.indexOf(b.match),
  )[0] ?? null;

const WHERE: Record<OutcomeMatch, string> = {
  draft: 'The pipeline entry of this draft in Knitting',
  person: 'A pipeline entry for this person in Knitting',
  address: 'A pipeline entry for this address in Knitting',
};

/** One paragraph the owner can act on. */
export const recipientOutcomeText = (outcome: BlockingOutcome, match: OutcomeMatch): string => {
  const what = outcome === 'OPT_OUT' ? 'an opt-out' : 'a bounce';
  const variant = match === 'address' ? ' (it may be on another contact with the same address: +tags and Gmail dots are ignored)' : '';

  return `${WHERE[match]} records ${what}${variant}. Nothing can be approved or sent to this address. If that is a mistake, change the Outcome of that pipeline entry in Knitting.`;
};

/** Short form for the history list: "Approval withdrawn: …". */
export const recipientOutcomeShort = (outcome: string | undefined): string =>
  outcome === 'BOUNCED' ? 'a bounce is recorded in Knitting' : 'an opt-out is recorded in Knitting';
