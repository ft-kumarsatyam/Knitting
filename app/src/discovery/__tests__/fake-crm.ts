// An in-memory stand-in for the CRM API: enough of the query shapes used by discovery.
// It is not the real server. It enforces only the unique values listed below.
import { type CrmClient } from 'src/discovery/crm';
import { PROVIDERS } from 'src/discovery/registry';

const OBJECTS: Record<string, string> = {
  company: 'companies',
  person: 'people',
  contactMethod: 'contactMethods',
  jobOpening: 'jobOpenings',
  discoverySource: 'discoverySources',
  discoveryRun: 'discoveryRuns',
  sourceRule: 'sourceRules',
};

// Unless a test seeds its own rules, every source Knitting can read is approved.
const APPROVED = PROVIDERS.filter((provider) => provider.connector).map(({ key }) => ({
  id: `rule-${key}`,
  providerKey: key,
  reviewStatus: 'APPROVED',
  reviewedOn: '2026-01-01',
  isOn: true,
}));

const UNIQUE: Record<string, (record: any) => string | undefined> = {
  companies: (record) => record.domainName?.primaryLinkUrl,
  contactMethods: (record) => record.name,
  jobOpenings: (record) => record.externalKey,
  discoverySources: (record) => record.sourceKey,
  sourceRules: (record) => record.providerKey,
};

const capitalise = (value: string) => value[0].toUpperCase() + value.slice(1);

const matches = (record: any, filter: any): boolean =>
  Object.entries(filter ?? {}).every(([field, condition]: [string, any]) => {
    if (field === 'or') return condition.some((entry: any) => matches(record, entry));
    if (field === 'and') return condition.every((entry: any) => matches(record, entry));
    if ('eq' in condition) return record[field] === condition.eq;
    if ('in' in condition) return condition.in.includes(record[field]);
    if ('lt' in condition) return Boolean(record[field]) && record[field] < condition.lt;
    if ('startsWith' in condition) return String(record[field] ?? '').startsWith(condition.startsWith);
    if (condition.is === 'NULL') return record[field] === undefined || record[field] === null;
    if (condition.is === 'NOT_NULL') return record[field] !== undefined && record[field] !== null;

    throw new Error(`fake CRM does not know this filter on ${field}`);
  });

const mentions = (filter: any, name: string): boolean => JSON.stringify(filter ?? {}).includes(`"${name}"`);

export const fakeCrm = (seed: Record<string, any[]> = {}) => {
  const tables: Record<string, any[]> = Object.fromEntries(
    Object.values(OBJECTS).map((plural) => [plural, structuredClone(seed[plural] ?? (plural === 'sourceRules' ? APPROVED : []))]),
  );
  const calls: string[] = [];
  const refuse = new Set<string>();
  let nextId = 0;

  const visible = (plural: string, filter: any) =>
    tables[plural].filter((record) => (mentions(filter, 'deletedAt') || !record.deletedAt) && matches(record, filter));

  const insert = (plural: string, data: any) => {
    const key = UNIQUE[plural]?.(data);

    if (refuse.has(data.name?.firstName ?? data.name)) throw new Error('refused by the fake CRM');
    if (key && tables[plural].some((record) => !record.deletedAt && UNIQUE[plural](record) === key)) {
      throw new Error(`duplicate value in ${plural}: ${key}`);
    }

    const record = { id: data.id ?? `fake-${++nextId}`, ...structuredClone(data) };

    tables[plural].push(record);

    return { id: record.id };
  };

  const client: CrmClient = {
    query: async (selection) => {
      const [[name, request]] = Object.entries<any>(selection);

      calls.push(name);

      const plural = OBJECTS[name];

      if (plural) {
        return { [name]: structuredClone(visible(plural, request.__args.filter)[0]) ?? null };
      }

      const { first = 60, after, filter } = request.__args ?? {};
      const all = visible(name, filter);
      const start = after ? Number(after) : 0;
      const page = all.slice(start, start + first);

      return {
        [name]: {
          totalCount: all.length,
          pageInfo: { hasNextPage: start + first < all.length, endCursor: String(start + first) },
          edges: page.map((node) => ({ node: structuredClone(node) })),
        },
      };
    },
    mutation: async (selection) => {
      const [[name, request]] = Object.entries<any>(selection);
      const { id, data, filter } = request.__args;

      calls.push(name);

      for (const [singular, plural] of Object.entries(OBJECTS)) {
        if (name === `create${capitalise(singular)}`) return { [name]: insert(plural, data) };

        if (name === `create${capitalise(plural)}`) {
          // All or nothing, as one statement.
          const before = tables[plural].length;

          try {
            return { [name]: data.map((entry: any) => insert(plural, entry)) };
          } catch (error) {
            tables[plural].length = before;
            throw error;
          }
        }

        if (name === `update${capitalise(singular)}`) {
          const record = tables[plural].find((entry) => entry.id === id);

          if (!record) throw new Error(`${singular} ${id} not found`);
          Object.assign(record, structuredClone(data));

          return { [name]: { id } };
        }

        if (name === `update${capitalise(plural)}`) {
          const records = visible(plural, filter);

          records.forEach((record) => Object.assign(record, structuredClone(data)));

          return { [name]: records.map((record) => ({ id: record.id })) };
        }
      }

      throw new Error(`fake CRM does not know ${name}`);
    },
  };

  return { client, tables, calls, refuse };
};
