// For edits made outside the Knitting editor (the record title, a table cell, the API): the
// stored fact check is rewritten as out of date. No Claude and no key involved.
import { readOne } from 'src/ai/crm';
import { staleEvidence } from 'src/ai/fact-lines';
import { type CrmClient, updateRecord } from 'src/discovery/crm';

export const markStaleFactCheck = async (client: CrmClient, draftId: string): Promise<boolean> => {
  const draft = await readOne(client, 'outreachMessage', draftId, { subject: true, body: true, evidence: true });
  const evidence = draft && staleEvidence(draft.evidence, draft.subject ?? '', draft.body ?? '');

  if (!evidence) return false;

  await updateRecord(client, 'outreachMessage', draft.id, { evidence });

  return true;
};
