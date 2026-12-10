// The only place that talks to the CRM: its GraphQL API, with the "Knitting agent" key.
// Reads are fixed queries. Writes go through MCP_WRITES and nothing else. The key never appears in
// an error.
import { redactSecrets } from './redact.ts';
import { cleanLine } from './text.ts';
import { inputTypeOf, isWriteName, MCP_WRITES, type WriteName } from './writes.ts';

export type CrmErrorKind = 'unreachable' | 'unauthenticated' | 'forbidden' | 'refused';

export class CrmError extends Error {
  readonly kind: CrmErrorKind;

  constructor(kind: CrmErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

// A change the allow-list does not contain. Nothing was sent to the CRM.
export class WriteRefusedError extends Error {}

export type Crm = {
  query: (query: string, variables?: Record<string, unknown>) => Promise<any>;
  create: (name: WriteName, data: Record<string, unknown>) => Promise<string>;
  update: (name: WriteName, id: string, data: Record<string, unknown>) => Promise<void>;
};

export type CrmOptions = {
  baseUrl: string;
  apiKey: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
};

const FORBIDDEN = /forbidden|permission|not allowed|access denied/i;

export const createCrm = ({ baseUrl, apiKey, fetch = globalThis.fetch, timeoutMs = 10_000 }: CrmOptions): Crm => {
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/graphql`;
  const clean = (text: unknown) => cleanLine(redactSecrets(String(text ?? ''), [apiKey]), 300);

  const request = async (query: string, variables: Record<string, unknown>) => {
    let response: Response;

    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(timeoutMs),
        // The key must never follow a redirect to another address (L5): fetch then throws instead.
        redirect: 'error',
      });
    } catch {
      throw new CrmError('unreachable', 'Could not reach the Knitting CRM.');
    }

    let payload: any;

    try {
      payload = await response.json();
    } catch {
      payload = undefined;
    }

    const first = Array.isArray(payload?.errors) ? payload.errors[0] : undefined;
    const code = String(first?.extensions?.code ?? '');
    const message = clean(first?.message);

    if (response.status === 401 || code === 'UNAUTHENTICATED') {
      throw new CrmError('unauthenticated', 'The Knitting CRM did not accept the agent key.');
    }
    if (response.status === 403 || (first && FORBIDDEN.test(`${code} ${message}`))) {
      throw new CrmError('forbidden', `The Knitting agent key may not do this (${message || code || 'refused'}).`);
    }
    if (first) throw new CrmError('refused', `The Knitting CRM refused the request (${message || code || 'error'}).`);
    if (!response.ok) throw new CrmError('unreachable', `The Knitting CRM answered HTTP ${response.status}.`);
    if (!payload?.data) throw new CrmError('unreachable', 'The Knitting CRM sent no data.');

    return payload.data;
  };

  const checkWrite = (name: string, data: Record<string, unknown>) => {
    if (!isWriteName(name)) throw new WriteRefusedError(`This server may not make this change (${cleanLine(name, 60)}).`);

    const allowed: readonly string[] = MCP_WRITES[name];
    const extra = Object.keys(data).filter((field) => !allowed.includes(field));

    if (!data || typeof data !== 'object' || Array.isArray(data) || extra.length > 0) {
      throw new WriteRefusedError(`This server may not write ${extra.join(', ') || 'this'} with ${name}.`);
    }
  };

  return {
    query: async (query, variables = {}) => {
      // Reads only: a mutation never goes through here.
      if (!/^\s*query\b/.test(query) || /\bmutation\b/i.test(query)) throw new WriteRefusedError('Only reads go through query().');

      return request(query, variables);
    },
    create: async (name, data) => {
      checkWrite(name, data);

      if (!name.startsWith('create')) throw new WriteRefusedError(`${name} is not a create.`);

      const result = await request(`mutation Create($data: ${inputTypeOf(name)}!) { ${name}(data: $data) { id } }`, { data });
      const id = result?.[name]?.id;

      if (typeof id !== 'string') throw new CrmError('unreachable', 'The Knitting CRM did not return the new record id.');

      return id;
    },
    update: async (name, id, data) => {
      checkWrite(name, data);

      if (!name.startsWith('update') || typeof id !== 'string' || !id) throw new WriteRefusedError(`${name} is not an update of one record.`);

      await request(`mutation Update($id: UUID!, $data: ${inputTypeOf(name)}!) { ${name}(id: $id, data: $data) { id } }`, { id, data });
    },
  };
};

const PAGE_SIZE = 100;

// Every record matching the filter, page by page, up to a limit. More than that is an error, so a
// total (the month's spend) is never worked out from part of the list.
export const readAll = async (
  crm: Crm,
  list: string,
  filterType: string,
  filter: object,
  fields: string,
  maxPages = 10,
): Promise<any[]> => {
  const query = `query All($filter: ${filterType}, $after: String) {
    ${list}(filter: $filter, first: ${PAGE_SIZE}, after: $after) { edges { node { id ${fields} } } pageInfo { hasNextPage endCursor } } }`;
  const nodes: any[] = [];
  let after: string | null = null;

  for (let page = 0; page < maxPages; page++) {
    const data = await crm.query(query, { filter, after });
    const connection = data?.[list];

    if (!Array.isArray(connection?.edges)) throw new CrmError('unreachable', 'The Knitting CRM sent an unexpected list.');

    nodes.push(...connection.edges.map((edge: any) => edge?.node).filter((node: any) => typeof node?.id === 'string'));

    if (connection.pageInfo?.hasNextPage !== true) return nodes;

    after = typeof connection.pageInfo.endCursor === 'string' ? connection.pageInfo.endCursor : null;

    if (!after) throw new CrmError('unreachable', 'The Knitting CRM sent an unexpected list.');
  }

  throw new CrmError('refused', `Too many ${list} to read in full.`);
};

// The first `first` records, newest first when an order is given.
export const readSome = async (
  crm: Crm,
  list: string,
  filterType: string,
  filter: object,
  fields: string,
  first: number,
  orderBy = '',
): Promise<any[]> => {
  const data = await crm.query(
    `query Some($filter: ${filterType}) { ${list}(filter: $filter, first: ${Math.min(Math.max(1, Math.floor(first)), PAGE_SIZE)}${orderBy ? `, orderBy: ${orderBy}` : ''}) { edges { node { id ${fields} } } } }`,
    { filter },
  );
  const edges = data?.[list]?.edges;

  if (!Array.isArray(edges)) throw new CrmError('unreachable', 'The Knitting CRM sent an unexpected list.');

  return edges.map((edge: any) => edge?.node).filter((node: any) => typeof node?.id === 'string');
};
