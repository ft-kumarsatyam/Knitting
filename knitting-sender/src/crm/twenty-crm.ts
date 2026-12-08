import { BLOCKING_OUTCOMES, type RecipientOutcome } from '../core/recipient-outcome.ts';
import { addressSearchPatterns, matchRecipientOutcomes, recipientLinks, type RecipientRef } from './recipient-outcomes.ts';
import { CrmUnavailableError, type CrmClient, type CrmDraft, type CrmStatusUpdate } from './types.ts';

/**
 * Reads `outreachMessage` drafts from the Knitting CRM (Twenty GraphQL API) with the
 * sender's own limited API key (role "Knitting sender": reads outreach messages,
 * contact methods and people, and only the id, outcome and person of pipeline entries;
 * writes only the four copy fields).
 * The CRM never calls the sender.
 */
export type TwentyCrmOptions = {
  baseUrl: string;
  apiKey: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Field names verified against knitting-app/src/objects/outreach-message.object.ts, contact-method.object.ts and
// their relations. `verifiedAddress` needs the app version that adds it (CONTRACT 3a); an older CRM answers with an
// error, which the sender treats as unreachable: nothing can be approved or sent.
const DRAFT_FIELDS = `
  id subject body draftVersion factsUsed evidence promptVersion model senderStatus pipelineEntryId
  contactMethod { id name methodType verificationState source verificationProvider verifiedAt verificationReason verifiedAddress
                  personId person { name { firstName lastName } } }`;

/** Pages of 100; a recipient with more matches than this is not decided on part of the list. */
const PAGE_SIZE = 100;
const MAX_PAGES = 10;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

const toDraft = (node: any): CrmDraft => {
  if (!node || typeof node.id !== 'string' || !('subject' in node) || !('body' in node) || !('contactMethod' in node)) {
    throw new CrmUnavailableError('Knitting returned an unexpected record shape.');
  }

  const contact = node.contactMethod;
  const first = text(contact?.person?.name?.firstName) ?? '';
  const last = text(contact?.person?.name?.lastName) ?? '';
  const personName = `${first} ${last}`.trim() || null;

  return {
    id: node.id,
    subject: text(node.subject) ?? '',
    body: text(node.body) ?? '',
    draftVersion: typeof node.draftVersion === 'number' ? node.draftVersion : Number.NaN,
    contactMethod: contact
      ? {
          id: String(contact.id),
          value: text(contact.name) ?? '',
          methodType: text(contact.methodType) ?? '',
          verificationState: text(contact.verificationState) ?? 'UNKNOWN',
          source: text(contact.source),
          verificationProvider: text(contact.verificationProvider),
          verifiedAt: text(contact.verifiedAt),
          verifiedAddress: text(contact.verifiedAddress),
          verificationReason: text(contact.verificationReason),
          personId: text(contact.personId),
        }
      : null,
    pipelineEntryId: text(node.pipelineEntryId),
    personName,
    factsUsed: text(node.factsUsed),
    evidence: text(node.evidence),
    promptVersion: text(node.promptVersion),
    model: text(node.model),
    senderStatus: text(node.senderStatus),
  };
};

export class TwentyCrm implements CrmClient {
  readonly kind = 'twenty' as const;
  readonly #endpoint: string;
  readonly #apiKey: string;
  readonly #fetch: typeof globalThis.fetch;
  readonly #timeoutMs: number;

  constructor(options: TwentyCrmOptions) {
    const base = new URL(options.baseUrl);

    if (base.protocol !== 'https:' && !(base.protocol === 'http:' && LOCAL_HOSTS.has(base.hostname))) {
      throw new Error('The CRM URL must use https unless it is on this machine.');
    }

    this.#endpoint = new URL('graphql', base.href.endsWith('/') ? base.href : `${base.href}/`).href;
    this.#apiKey = options.apiKey;
    this.#fetch = options.fetch ?? globalThis.fetch;
    this.#timeoutMs = options.timeoutMs ?? 5_000;
  }

  async #request(query: string, variables: Record<string, unknown> = {}): Promise<any> {
    let response: Response;

    try {
      response = await this.#fetch(this.#endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${this.#apiKey}` },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
    } catch {
      throw new CrmUnavailableError('Could not reach Knitting.');
    }

    if (!response.ok) throw new CrmUnavailableError(`Knitting answered HTTP ${response.status}.`);

    let payload: any;

    try {
      payload = await response.json();
    } catch {
      throw new CrmUnavailableError('Knitting sent an unreadable reply.');
    }

    if (Array.isArray(payload?.errors) && payload.errors.length > 0) {
      const first = payload.errors[0];
      const code = first?.extensions?.code;

      if (code === 'NOT_FOUND') return { notFound: true };

      throw new CrmUnavailableError(`Knitting refused the request (${String(code ?? 'error')}).`);
    }

    if (!payload?.data) throw new CrmUnavailableError('Knitting sent no data.');

    return payload.data;
  }

  async listDrafts(): Promise<CrmDraft[]> {
    const data = await this.#request(
      `query { outreachMessages(first: 100, orderBy: [{ updatedAt: DescNullsLast }]) { edges { node { ${DRAFT_FIELDS} } } } }`,
    );
    const edges = data?.outreachMessages?.edges;

    if (!Array.isArray(edges)) throw new CrmUnavailableError('Knitting sent an unexpected list.');

    return edges.map((edge: any) => toDraft(edge?.node));
  }

  async getDraft(id: string): Promise<CrmDraft | null> {
    if (!UUID.test(id)) return null;

    const data = await this.#request(
      `query OneDraft($id: UUID!) { outreachMessage(filter: { id: { eq: $id } }) { ${DRAFT_FIELDS} } }`,
      { id },
    );

    if (data.notFound || data.outreachMessage === null) return null;

    return toDraft(data.outreachMessage);
  }

  /** Every record matching `filter`, page by page. Too many, or an unexpected shape, counts as unreachable. */
  async #all(list: string, filterType: string, filter: object, fields: string): Promise<Record<string, unknown>[]> {
    const query = `query All($filter: ${filterType}, $after: String) {
      ${list}(filter: $filter, first: ${PAGE_SIZE}, after: $after) { edges { node { ${fields} } } pageInfo { hasNextPage endCursor } } }`;
    const nodes: Record<string, unknown>[] = [];
    let after: string | null = null;

    for (let page = 0; page < MAX_PAGES; page++) {
      const data = await this.#request(query, { filter, after });
      const connection = data?.[list];

      if (data?.notFound || !Array.isArray(connection?.edges)) throw new CrmUnavailableError('Knitting sent an unexpected list.');

      for (const edge of connection.edges) {
        if (!edge?.node || typeof edge.node.id !== 'string') throw new CrmUnavailableError('Knitting sent an unexpected list.');
        nodes.push(edge.node);
      }

      if (connection.pageInfo?.hasNextPage !== true) return nodes;

      after = typeof connection.pageInfo.endCursor === 'string' ? connection.pageInfo.endCursor : null;

      if (!after) throw new CrmUnavailableError('Knitting sent an unexpected list.');
    }

    throw new CrmUnavailableError(`Too many ${list} to check. Nothing can be approved or sent to this address.`);
  }

  async blockingOutcomes(recipient: RecipientRef): Promise<RecipientOutcome[]> {
    // 1. Contact methods that may share the address (a superset; only exact key matches are kept).
    const contactMethods = (
      await this.#all(
        'contactMethods',
        'ContactMethodFilterInput',
        { or: addressSearchPatterns(recipient.address).map((pattern) => ({ name: { ilike: pattern } })) },
        'id name personId',
      )
    ).map((node) => ({ id: node.id as string, address: text(node.name) ?? '', personId: text(node.personId) }));
    const { contactMethodIds, personIds } = recipientLinks(recipient, contactMethods);

    // 2. Emails sent through any of them, for their pipeline entries.
    const messages = (
      await this.#all('outreachMessages', 'OutreachMessageFilterInput', { contactMethodId: { in: contactMethodIds } }, 'id contactMethodId pipelineEntryId')
    ).map((node) => ({ contactMethodId: text(node.contactMethodId) ?? '', pipelineEntryId: text(node.pipelineEntryId) }));
    const entryIds = [
      ...new Set([
        ...(recipient.pipelineEntryId ? [recipient.pipelineEntryId] : []),
        ...messages.flatMap((message) => (message.pipelineEntryId && contactMethodIds.includes(message.contactMethodId) ? [message.pipelineEntryId] : [])),
      ]),
    ];
    const ties = [
      ...(personIds.length > 0 ? [{ personId: { in: personIds } }] : []),
      ...(entryIds.length > 0 ? [{ id: { in: entryIds } }] : []),
    ];

    if (ties.length === 0) return [];

    // 3. Only the blocking entries, and only the three fields the sender key may read.
    const entries = (
      await this.#all(
        'campaignContacts',
        'CampaignContactFilterInput',
        { and: [{ outcome: { in: [...BLOCKING_OUTCOMES] } }, { or: ties }] },
        'id outcome personId',
      )
    ).map((node) => ({ id: node.id as string, personId: text(node.personId), outcome: node.outcome }));

    return matchRecipientOutcomes(recipient, { contactMethods, messages, entries });
  }

  async writeStatus(id: string, update: CrmStatusUpdate): Promise<void> {
    if (!UUID.test(id)) throw new CrmUnavailableError('Not a CRM record id.');

    await this.#request(
      'mutation CopyStatus($id: UUID!, $data: OutreachMessageUpdateInput!) { updateOutreachMessage(id: $id, data: $data) { id } }',
      {
        id,
        data: {
          senderStatus: update.senderStatus,
          sentAt: update.sentAt,
          gmailMessageId: update.gmailMessageId,
          gmailThreadId: update.gmailThreadId,
        },
      },
    );
  }
}
