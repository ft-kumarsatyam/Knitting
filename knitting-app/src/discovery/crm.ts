// The only place that talks to the CRM's API.

// The parts of CoreApiClient used here, so tests can pass a stand-in.
export type CrmClient = {
  query: (selection: any) => Promise<any>;
  mutation: (selection: any) => Promise<any>;
};

const PAGE_SIZE = 200;
// The server refuses a mutation that touches more than 100 records.
export const BATCH_SIZE = 60;

// Mentioning deletedAt makes the server include deleted records, so an import never brings one back.
const WITH_DELETED = { or: [{ deletedAt: { is: 'NULL' } }, { deletedAt: { is: 'NOT_NULL' } }] };

export const listRecords = async (
  client: CrmClient,
  plural: string,
  fields: object,
  filter: object = WITH_DELETED,
): Promise<any[]> => {
  const records: any[] = [];
  let after: string | undefined;

  do {
    const result = await client.query({
      [plural]: {
        __args: { first: PAGE_SIZE, filter, ...(after ? { after } : {}) },
        pageInfo: { hasNextPage: true, endCursor: true },
        edges: { node: { id: true, ...fields } },
      },
    });
    const page = result[plural];

    records.push(...page.edges.map((edge: any) => edge.node));
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : undefined;
  } while (after);

  return records;
};

const link = { primaryLinkUrl: true };

export type CrmSnapshot = { companies: any[]; people: any[]; contactMethods: any[]; jobs: any[] };

export const readSnapshot = async (client: CrmClient): Promise<CrmSnapshot> => {
  const companies = await listRecords(client, 'companies', {
    name: true,
    domainName: link,
    careersLink: link,
    hiringSignals: true,
    deletedAt: true,
  });
  const people = await listRecords(client, 'people', {
    name: { firstName: true, lastName: true },
    companyId: true,
    linkedinLink: link,
    publicSourceLink: link,
    emails: { primaryEmail: true },
    deletedAt: true,
  });
  const contactMethods = await listRecords(client, 'contactMethods', { name: true, personId: true, deletedAt: true });
  const jobs = await listRecords(client, 'jobOpenings', {
    name: true,
    location: true,
    companyId: true,
    externalKey: true,
    jobLink: link,
    deletedAt: true,
  });

  return { companies, people, contactMethods, jobs };
};

const capitalise = (value: string) => value[0].toUpperCase() + value.slice(1);

export const createRecord = async (client: CrmClient, singular: string, data: object): Promise<string> => {
  const name = `create${capitalise(singular)}`;
  const result = await client.mutation({ [name]: { __args: { data }, id: true } });

  return result[name].id;
};

export const updateRecord = async (client: CrmClient, singular: string, id: string, data: object) => {
  await client.mutation({ [`update${capitalise(singular)}`]: { __args: { id, data }, id: true } });
};

export const updateRecords = async (client: CrmClient, plural: string, ids: string[], data: object) => {
  for (let start = 0; start < ids.length; start += BATCH_SIZE) {
    await client.mutation({
      [`update${capitalise(plural)}`]: {
        __args: { filter: { id: { in: ids.slice(start, start + BATCH_SIZE) } }, data },
        id: true,
      },
    });
  }
};

// Batched. A refused batch is retried one record at a time, so one bad row does not lose the others.
export const createRecords = async (
  client: CrmClient,
  singular: string,
  plural: string,
  records: { id: string; [field: string]: unknown }[],
): Promise<Map<string, string>> => {
  const failures = new Map<string, string>();

  for (let start = 0; start < records.length; start += BATCH_SIZE) {
    const batch = records.slice(start, start + BATCH_SIZE);

    try {
      await client.mutation({ [`create${capitalise(plural)}`]: { __args: { data: batch }, id: true } });
    } catch {
      for (const record of batch) {
        try {
          await createRecord(client, singular, record);
        } catch (error) {
          failures.set(record.id, error instanceof Error ? error.message.slice(0, 200) : 'refused by the CRM');
        }
      }
    }
  }

  return failures;
};
