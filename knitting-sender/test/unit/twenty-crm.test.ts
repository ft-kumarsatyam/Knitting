import { describe, expect, it } from 'vitest';

import { TwentyCrm } from '../../src/crm/twenty-crm.ts';
import { CrmUnavailableError } from '../../src/crm/types.ts';

const ID = '3f0c8a52-6a4e-4b8e-9a59-1d2a4c1e9b10';

type Call = { url: string; init: RequestInit; body: { query: string; variables?: Record<string, unknown> } };

const mockFetch = (respond: (call: Call) => Response | Promise<Response>) => {
  const calls: Call[] = [];
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(url), init: init!, body: JSON.parse(String(init!.body)) };
    calls.push(call);

    return respond(call);
  };

  return { calls, fetch: fetch as typeof globalThis.fetch };
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

const node = {
  id: ID,
  subject: 'Backend role',
  body: 'Hello',
  draftVersion: 2,
  factsUsed: 'Fact',
  evidence: 'Evidence',
  promptVersion: null,
  model: null,
  senderStatus: 'DRAFT',
  pipelineEntryId: 'pe-1',
  contactMethod: {
    id: 'cm-1',
    name: 'Person@Example.test',
    methodType: 'EMAIL',
    verificationState: 'VALID',
    person: { name: { firstName: 'Asha', lastName: 'Rao' } },
  },
};

const crm = (fetch: typeof globalThis.fetch) =>
  new TwentyCrm({ baseUrl: 'http://localhost:2020/', apiKey: 'test-key', fetch, timeoutMs: 1000 });

describe('Twenty CRM client (outreachMessage, CONTRACT section 3)', () => {
  it('reads one draft by id with the limited key and maps it', async () => {
    const { calls, fetch } = mockFetch(() => json({ data: { outreachMessage: node } }));

    const draft = await crm(fetch).getDraft(ID);

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('http://localhost:2020/graphql');
    expect(new Headers(calls[0]!.init.headers).get('authorization')).toBe('Bearer test-key');
    expect(calls[0]!.body.query).toMatch(/outreachMessage\(filter: \{ id: \{ eq: \$id \} \}\)/);
    expect(calls[0]!.body.variables).toEqual({ id: ID });
    expect(calls[0]!.body.query).not.toMatch(/pipelineEntry\s*\{/); // the sender key cannot read pipeline entries
    expect(draft).toEqual({
      id: ID,
      subject: 'Backend role',
      body: 'Hello',
      draftVersion: 2,
      contactMethod: {
        id: 'cm-1',
        value: 'Person@Example.test',
        methodType: 'EMAIL',
        verificationState: 'VALID',
        source: null,
        verificationProvider: null,
        verifiedAt: null,
        verifiedAddress: null,
        verificationReason: null,
      },
      pipelineEntryId: 'pe-1',
      personName: 'Asha Rao',
      factsUsed: 'Fact',
      evidence: 'Evidence',
      promptVersion: null,
      model: null,
      senderStatus: 'DRAFT',
    });
  });

  it('reads who verified the address, when, and why (T7)', async () => {
    const verified = {
      ...node,
      contactMethod: { ...node.contactMethod, verificationProvider: 'Hunter', verifiedAt: '2026-03-10T05:00:00.000Z', verificationReason: 'accept_all: false' },
    };
    const { calls, fetch } = mockFetch(() => json({ data: { outreachMessage: verified } }));

    const draft = await crm(fetch).getDraft(ID);

    expect(calls[0]!.body.query).toMatch(/contactMethod \{[^}]*verificationProvider verifiedAt verificationReason/);
    expect(draft?.contactMethod).toMatchObject({
      verificationState: 'VALID',
      verificationProvider: 'Hunter',
      verifiedAt: '2026-03-10T05:00:00.000Z',
      verificationReason: 'accept_all: false',
    });
  });

  it('reads where the address came from and which address was checked (CONTRACT 3a)', async () => {
    const checked = {
      ...node,
      contactMethod: { ...node.contactMethod, source: 'PUBLIC_PAGE', verifiedAddress: 'person@example.test' },
    };
    const { calls, fetch } = mockFetch(() => json({ data: { outreachMessage: checked } }));

    const draft = await crm(fetch).getDraft(ID);

    expect(calls[0]!.body.query).toMatch(/contactMethod \{[^}]*\bsource\b/);
    expect(calls[0]!.body.query).toMatch(/contactMethod \{[^}]*\bverifiedAddress\b/);
    expect(draft?.contactMethod).toMatchObject({ source: 'PUBLIC_PAGE', verifiedAddress: 'person@example.test' });
  });

  it('lists drafts with the same contact method fields', async () => {
    const { calls, fetch } = mockFetch(() => json({ data: { outreachMessages: { edges: [{ node }] } } }));

    await crm(fetch).listDrafts();

    expect(calls[0]!.body.query).toMatch(/contactMethod \{[^}]*\bsource\b[^}]*\bverifiedAddress\b/);
  });

  it('returns null for a missing record or a non-uuid id, without calling the CRM for the latter', async () => {
    const { calls, fetch } = mockFetch(() => json({ data: { outreachMessage: null } }));

    expect(await crm(fetch).getDraft(ID)).toBeNull();
    expect(await crm(fetch).getDraft('not-a-uuid')).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it('lists drafts', async () => {
    const { calls, fetch } = mockFetch(() => json({ data: { outreachMessages: { edges: [{ node }] } } }));

    const drafts = await crm(fetch).listDrafts();

    expect(drafts.map((d) => d.id)).toEqual([ID]);
    expect(calls[0]!.body.query).toMatch(/outreachMessages\(/);
  });

  it.each([
    ['HTTP 500', () => new Response('boom', { status: 500 })],
    ['HTTP 401', () => new Response('no', { status: 401 })],
    ['GraphQL errors', () => json({ errors: [{ message: 'Forbidden' }] })],
    ['network failure', () => Promise.reject(new TypeError('fetch failed'))],
    ['malformed record', () => json({ data: { outreachMessage: { id: ID } } })],
  ])('treats %s as unreachable (no send) and never leaks the key', async (_label, respond) => {
    const { fetch } = mockFetch(respond as () => Response);
    const error = await crm(fetch).getDraft(ID).catch((caught) => caught);

    expect(error).toBeInstanceOf(CrmUnavailableError);
    expect(String(error.message)).not.toContain('test-key');
  });

  it('times out slow responses as unreachable', async () => {
    const fetch = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted'))))) as unknown as typeof globalThis.fetch;
    const slow = new TwentyCrm({ baseUrl: 'http://localhost:2020', apiKey: 'k', fetch, timeoutMs: 50 });

    await expect(slow.getDraft(ID)).rejects.toBeInstanceOf(CrmUnavailableError);
  });

  it('writes back only the four read-only copies, with uppercase status', async () => {
    const { calls, fetch } = mockFetch(() => json({ data: { updateOutreachMessage: { id: ID } } }));

    await crm(fetch).writeStatus(ID, {
      senderStatus: 'SENT',
      sentAt: '2026-03-15T06:00:00.000Z',
      gmailMessageId: 'g1',
      gmailThreadId: 't1',
    });

    expect(calls[0]!.body.query).toMatch(/updateOutreachMessage\(id: \$id, data: \$data\)/);
    expect(calls[0]!.body.variables).toEqual({
      id: ID,
      data: { senderStatus: 'SENT', sentAt: '2026-03-15T06:00:00.000Z', gmailMessageId: 'g1', gmailThreadId: 't1' },
    });
  });

  it('refuses a non-local http URL (keys only over https or to this machine)', () => {
    expect(() => new TwentyCrm({ baseUrl: 'http://crm.example.com', apiKey: 'k' })).toThrow(/https/);
    expect(() => new TwentyCrm({ baseUrl: 'https://crm.example.com', apiKey: 'k' })).not.toThrow();
  });
});
