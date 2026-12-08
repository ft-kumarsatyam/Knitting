// Three approvals the owner gave on 8 December 2026. Their terms were read as not allowing automated
// collection; the owner says they hold written permission, and the replies are not in this project.
// A rule that already exists, deleted or changed, is left alone.
import { type CrmClient, createRecord, listRecords } from 'src/discovery/crm';

const REPLY_NOT_SAVED = 'The reply is not saved in this project.';

export const OWNER_APPROVED = [
  {
    providerKey: 'INC42',
    name: 'Inc42',
    reviewNote: `Approved on your word: you say you hold written permission for automated reading. ${REPLY_NOT_SAVED}`,
  },
  {
    providerKey: 'ENTRACKR',
    name: 'Entrackr',
    reviewNote: `Approved on your word: you say you hold written permission for automated collection and use to contact companies. ${REPLY_NOT_SAVED}`,
  },
  {
    providerKey: 'YC_DIRECTORY',
    name: 'Y Combinator directory',
    reviewNote: `Approved on your word: you say you hold written permission from Y Combinator to collect the company directory. ${REPLY_NOT_SAVED} Knitting reads yc-oss, an unofficial copy not run by Y Combinator.`,
  },
];

export const seedSourceRules = async (client: CrmClient) => {
  // Listing without a filter includes deleted records.
  const existing = new Set((await listRecords(client, 'sourceRules', { providerKey: true, deletedAt: true })).map((rule) => rule.providerKey));
  const missing = OWNER_APPROVED.filter((rule) => !existing.has(rule.providerKey));

  for (const rule of missing) {
    await createRecord(client, 'sourceRule', { ...rule, reviewStatus: 'APPROVED', reviewedOn: '2026-12-08', isOn: true });
  }

  return { added: missing.map((rule) => rule.providerKey) };
};
