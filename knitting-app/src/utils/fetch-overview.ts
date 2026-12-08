import { type CoreApiClient } from 'twenty-client-sdk/core';

// Filters in the URL form the CRM's list pages read: filter[field][OPERAND]=value.
export type ListFilter = { filter: Record<string, Record<string, string | string[]>> };

export type OverviewItem = { label: string; count: number; objectNamePlural: string; listFilter?: ListFilter };

export type OverviewData = {
  attention: OverviewItem[];
  records: OverviewItem[];
  stages: { label: string; count: number }[];
};

export const PIPELINE_STAGES: [value: string, label: string][] = [
  ['RESEARCHING', 'Researching'],
  ['READY_TO_DRAFT', 'Ready to draft'],
  ['DRAFTED', 'Drafted'],
  ['AWAITING_APPROVAL', 'Awaiting approval'],
  ['APPROVED', 'Approved'],
  ['SENT', 'Sent'],
  ['REPLIED', 'Replied'],
  ['MEETING', 'Meeting'],
  ['CLOSED', 'Closed'],
  ['SUPPRESSED', 'Suppressed'],
];

// A row counts one select value, and opens the list filtered to the same value.
type Query = [label: string, objectNamePlural: string, only?: [field: string, value: string]];

const ATTENTION: Query[] = [
  ['Drafts awaiting approval', 'campaignContacts', ['stage', 'AWAITING_APPROVAL']],
  ['Contacts awaiting verification', 'contactMethods', ['verificationState', 'UNVERIFIED']],
  ['Skills to confirm', 'candidateSkills', ['level', 'NEEDS_CONFIRMATION']],
];

const RECORDS: Query[] = [
  ['Companies', 'companies'],
  ['Jobs saved', 'jobOpenings'],
  ['Verified contacts', 'contactMethods', ['verificationState', 'VALID']],
];

const count = async (client: CoreApiClient, plural: string, filter: object): Promise<number> => {
  const result: any = await client.query({
    [plural]: { __args: { filter }, totalCount: true },
  } as any);

  return result[plural].totalCount;
};

const countAll = (client: CoreApiClient, queries: Query[]): Promise<OverviewItem[]> =>
  Promise.all(
    queries.map(async ([label, objectNamePlural, only]) => ({
      label,
      objectNamePlural,
      count: await count(client, objectNamePlural, only ? { [only[0]]: { eq: only[1] } } : {}),
      ...(only ? { listFilter: { filter: { [only[0]]: { IS: [only[1]] } } } } : {}),
    })),
  );

export const fetchOverview = async (client: CoreApiClient): Promise<OverviewData> => {
  const [attention, records, pipelineTotal] = await Promise.all([
    countAll(client, ATTENTION),
    countAll(client, RECORDS),
    count(client, 'campaignContacts', {}),
  ]);

  // An empty pipeline needs no per-stage requests.
  const stages =
    pipelineTotal === 0
      ? []
      : await Promise.all(
          PIPELINE_STAGES.map(async ([value, label]) => ({
            label,
            count: await count(client, 'campaignContacts', { stage: { eq: value } }),
          })),
        );

  return { attention: attention.filter((item) => item.count > 0), records, stages };
};
