import { CrmUnavailableError, type CrmClient, type CrmDraft, type CrmStatusUpdate } from './types.ts';

/**
 * Reads `outreachMessage` drafts from the Knitting CRM (Twenty GraphQL API) with the
 * sender's own limited API key (role "Knitting sender": reads outreach messages,
 * contact methods and people; writes only the four copy fields).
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
                  person { name { firstName lastName } } }`;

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
