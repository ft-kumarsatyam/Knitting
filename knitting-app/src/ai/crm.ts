// What AI code may read and write in the CRM.
//
// The app role has to allow whole objects (an app role cannot limit single fields), so the
// narrower rule is here: AI code writes drafts, research and usage records, never a contact
// method, a person, a pipeline entry or any of the sender's copy fields. It cannot approve or
// send anything; only the Knitting sender can, with its own sign-in.
import { type CrmClient, listRecords } from 'src/discovery/crm';

const DRAFT_TEXT = ['subject', 'body', 'draftVersion', 'factsUsed', 'removedFactIds', 'evidence', 'promptVersion', 'model'];
const RESEARCH = [
  'name', 'summary', 'recommendation', 'score', 'roleScore', 'skillsScore', 'companyScore', 'hiringScore',
  'contactScore', 'explanation', 'hiringSignals', 'technologySignals', 'unknowns', 'evidence', 'factsUsed',
  'contactName', 'pastedNote', 'pastedLink', 'inputHash', 'model', 'promptVersion', 'researchedAt',
];
const USAGE = [
  'name', 'taskType', 'state', 'model', 'promptVersion', 'inputTokens', 'outputTokens', 'cacheReadTokens',
  'cacheWriteTokens', 'estimatedCostUsd', 'startedAt', 'note',
];

const SHORTLIST = [
  'name', 'state', 'startedBy', 'requestedCount', 'draftCount', 'costUsd', 'items', 'report', 'note', 'startedAt',
  'finishedAt', 'stepStartedAt',
];

export const AI_WRITES: Record<string, readonly string[]> = {
  createOutreachMessage: ['id', ...DRAFT_TEXT, 'contactMethodId', 'pipelineEntryId'],
  // The shortlist's own account of what it did.
  createShortlistRun: ['id', ...SHORTLIST],
  updateShortlistRun: SHORTLIST,
  updateOutreachMessage: DRAFT_TEXT,
  createCompanyResearch: [...RESEARCH, 'companyId'],
  // The only changes to a saved research record are the owner's own score and the interview briefing.
  updateCompanyResearch: ['overrideScore', 'overrideReason', 'overriddenAt', 'overrideHistory', 'interviewBriefing', 'briefedAt'],
  createAiUsage: USAGE,
  updateAiUsage: USAGE,
};

export const guardAiClient = (client: CrmClient): CrmClient => ({
  query: (selection) => client.query(selection),
  mutation: async (selection) => {
    const names = Object.keys(selection ?? {});
    const name = names[0];
    const allowed = Object.prototype.hasOwnProperty.call(AI_WRITES, name) ? AI_WRITES[name] : undefined;
    const { data, id, ...otherArguments } = selection?.[name]?.__args ?? {};
    const isSingleRecord =
      data && typeof data === 'object' && !Array.isArray(data) && Object.keys(otherArguments).length === 0;
    const returnsOnlyId = Object.keys(selection?.[name] ?? {}).every((key) => key === '__args' || key === 'id');

    if (
      names.length !== 1 ||
      !allowed ||
      !isSingleRecord ||
      !returnsOnlyId ||
      (name.startsWith('update') && typeof id !== 'string') ||
      !Object.keys(data).every((field) => allowed.includes(field))
    ) {
      throw new Error(`AI features may not make this change (${names.join(', ') || 'nothing'}).`);
    }

    return client.mutation(selection);
  },
});

// A filter that does not mention deletedAt leaves deleted records out.
export const readAll = (client: CrmClient, plural: string, fields: object, filter: object = {}) =>
  listRecords(client, plural, fields, filter);

export const readOne = async (client: CrmClient, singular: string, id: string, fields: object): Promise<any> => {
  if (!id || typeof id !== 'string') return undefined;

  const [record] = await readAll(client, PLURALS[singular], fields, { id: { eq: id } });

  return record;
};

const PLURALS: Record<string, string> = {
  company: 'companies',
  person: 'people',
  contactMethod: 'contactMethods',
  jobOpening: 'jobOpenings',
  outreachMessage: 'outreachMessages',
  companyResearch: 'companyResearches',
};
