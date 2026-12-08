// Who must not be written to, across the spellings of one mailbox. The sender's suppression list
// lives in the sender and cannot be read from here; the sender enforces it at approve and send.
import { listRecords, type CrmClient } from 'src/discovery/crm';

// The same rule as the sender's address key: +tags dropped, and for Gmail the dots too.
export const addressKey = (address: string): string => {
  const lower = address.trim().toLowerCase();
  const at = lower.lastIndexOf('@');

  if (at < 0) return lower;

  let local = lower.slice(0, at).split('+')[0];
  let domain = lower.slice(at + 1);

  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    domain = 'gmail.com';
    local = local.replace(/\./g, '');
  }

  return `${local}@${domain}`;
};

const WHY = ' under another spelling or record of the same mailbox.';

export const mailboxBlocker = async (client: CrmClient, methodId: string, address: string): Promise<string | undefined> => {
  const live = (plural: string, fields: object, filter: object) => listRecords(client, plural, fields, filter);
  const key = addressKey(address ?? '');
  const same = (await live('contactMethods', { name: true, personId: true }, {})).filter(
    (method) => method.id !== methodId && addressKey(String(method.name ?? '')) === key,
  );

  if (same.length === 0) return undefined;

  const people = same.map((method) => method.personId).filter(Boolean);

  if (people.length) {
    const records = await live('people', { contactStatus: true }, { id: { in: people } });

    if (records.some((person) => person.contactStatus === 'DO_NOT_CONTACT')) return `Marked "Do not contact"${WHY}`;
  }

  const entries = people.length ? await live('campaignContacts', { stage: true, outcome: true }, { personId: { in: people } }) : [];
  const messages = await live('outreachMessages', { senderStatus: true, pipelineEntryId: true }, {
    contactMethodId: { in: same.map((method) => method.id) },
  });
  const linked = messages.map((message) => message.pipelineEntryId).filter(Boolean);

  if (linked.length) entries.push(...(await live('campaignContacts', { stage: true, outcome: true }, { id: { in: linked } })));

  if (entries.some((entry) => entry.stage === 'SUPPRESSED' || entry.outcome === 'OPT_OUT')) return `Opted out or suppressed${WHY}`;
  if (entries.some((entry) => entry.outcome === 'BOUNCED') || messages.some((message) => message.senderStatus === 'BOUNCED')) {
    return `An email bounced${WHY}`;
  }

  return undefined;
};
