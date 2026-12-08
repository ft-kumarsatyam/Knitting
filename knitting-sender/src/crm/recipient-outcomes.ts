// Review finding M3: which CRM pipeline entries with outcome OPT_OUT or BOUNCED belong to a recipient.
// Shared by every CrmClient so the rule is the same in tests, the demo and the real CRM.
import { addressKey, isGmailKey } from '../core/address-key.ts';
import { isBlockingOutcome, type OutcomeMatch, type RecipientOutcome } from '../core/recipient-outcome.ts';

/** Who the draft is to, as read from the CRM. */
export type RecipientRef = {
  /** The recipient address (any case or spacing). */
  address: string;
  contactMethodId: string;
  personId: string | null;
  pipelineEntryId: string | null;
};

export type OutcomeSources = {
  /** Contact methods that may share the address (a superset is fine; only exact key matches count). */
  contactMethods: { id: string; address: string; personId: string | null }[];
  /** Emails (outreach messages) sent through those contact methods, with their pipeline entry. */
  messages: { contactMethodId: string; pipelineEntryId: string | null }[];
  /** Pipeline entries (any outcome; only OPT_OUT and BOUNCED count). */
  entries: { id: string; personId: string | null; outcome: unknown }[];
};

/** The people, contact methods and pipeline entries tied to the recipient. */
export const recipientLinks = (
  recipient: RecipientRef,
  contactMethods: OutcomeSources['contactMethods'],
): { contactMethodIds: string[]; personIds: string[]; addressPersonIds: Set<string> } => {
  const key = addressKey(recipient.address);
  const same = contactMethods.filter((method) => addressKey(method.address) === key);
  const contactMethodIds = [...new Set([recipient.contactMethodId, ...same.map((method) => method.id)])];
  const addressPersonIds = new Set(same.map((method) => method.personId).filter((id): id is string => Boolean(id)));
  const personIds = [...new Set([...(recipient.personId ? [recipient.personId] : []), ...addressPersonIds])];

  return { contactMethodIds, personIds, addressPersonIds };
};

/** Every pipeline entry with outcome OPT_OUT or BOUNCED that belongs to the recipient, with how it matched. */
export const matchRecipientOutcomes = (recipient: RecipientRef, sources: OutcomeSources): RecipientOutcome[] => {
  const { contactMethodIds, addressPersonIds } = recipientLinks(recipient, sources.contactMethods);
  const methods = new Set(contactMethodIds);
  const emailedEntries = new Set(
    sources.messages
      .filter((message) => methods.has(message.contactMethodId) && message.pipelineEntryId)
      .map((message) => message.pipelineEntryId as string),
  );
  const found: RecipientOutcome[] = [];

  for (const entry of sources.entries) {
    if (!isBlockingOutcome(entry.outcome)) continue;

    let match: OutcomeMatch | null = null;

    if (recipient.pipelineEntryId && entry.id === recipient.pipelineEntryId) match = 'draft';
    else if (recipient.personId && entry.personId === recipient.personId) match = 'person';
    else if ((entry.personId && addressPersonIds.has(entry.personId)) || emailedEntries.has(entry.id)) match = 'address';

    if (match) found.push({ entryId: entry.id, outcome: entry.outcome, match });
  }

  return found;
};

// ILIKE treats % and _ as wildcards and \ as the escape. Turning each into _ (any one character)
// keeps the pattern a superset without relying on the server's escape handling.
const literal = (text: string): string => text.replace(/[%_\\]/g, '_');

/**
 * ILIKE patterns that together find every stored address with the recipient's key (and some
 * others, which the caller drops by comparing keys). Leading and trailing % allow spaces.
 */
export const addressSearchPatterns = (address: string): string[] => {
  const key = addressKey(address);
  const at = key.lastIndexOf('@');

  if (at < 0) return [`%${literal(key)}%`];

  const local = key.slice(0, at);
  const domain = key.slice(at + 1);

  if (isGmailKey(key)) {
    // Dots may sit anywhere in a Gmail local part, and a +tag may follow it.
    const spread = `%${[...local].map(literal).join('%')}%@`;

    return [`${spread}gmail.com%`, `${spread}googlemail.com%`];
  }

  return [`%${literal(local)}@${literal(domain)}%`, `%${literal(local)}+%@${literal(domain)}%`];
};
