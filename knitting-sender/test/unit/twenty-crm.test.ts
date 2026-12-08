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
    expect(calls[0]!.body.query).not.toMatch(/pipelineEntry\s*\{/); // pipeline entries are read separately (blockingOutcomes)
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
        personId: null,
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

  it('reads the person of the contact method (M3: opt-outs are matched by person too)', async () => {
    const withPerson = { ...node, contactMethod: { ...node.contactMethod, personId: 'p-1' } };
    const { calls, fetch } = mockFetch(() => json({ data: { outreachMessage: withPerson } }));

    const draft = await crm(fetch).getDraft(ID);

    expect(calls[0]!.body.query).toMatch(/contactMethod \{[^}]*\bpersonId\b/);
    expect(draft?.contactMethod?.personId).toBe('p-1');
  });
});

describe('Twenty CRM client: opt-outs and bounces recorded on pipeline entries (review finding M3)', () => {
  const RECIPIENT = { address: 'asha.rao@gmail.com', contactMethodId: 'cm-1', personId: 'p-1', pipelineEntryId: 'pe-own' };
  const page = (key: string, nodes: object[], hasNextPage = false, endCursor: string | null = null) =>
    json({ data: { [key]: { edges: nodes.map((n) => ({ node: n })), pageInfo: { hasNextPage, endCursor } } } });

  type Answers = { contactMethods?: object[]; outreachMessages?: object[]; campaignContacts?: object[] };

  const server = (answers: Answers) =>
    mockFetch(({ body }) => {
      for (const key of ['contactMethods', 'outreachMessages', 'campaignContacts'] as const) {
        if (body.query.includes(`${key}(`)) return page(key, answers[key] ?? []);
      }

      return json({ errors: [{ message: 'unexpected query' }] });
    });

  it('finds contact methods with a variant of the address, then the opt-out and bounce entries for them, the person and the draft', async () => {
    const { calls, fetch } = server({
      contactMethods: [
        { id: 'cm-9', name: 'Asha.Rao+jobs@GoogleMail.com', personId: 'p-9' },
        { id: 'cm-x', name: 'ashara.ox@gmail.com', personId: 'p-x' },
      ],
      outreachMessages: [{ id: 'm-1', contactMethodId: 'cm-9', pipelineEntryId: 'pe-m' }],
      campaignContacts: [{ id: 'pe-9', personId: 'p-9', outcome: 'OPT_OUT' }],
    });

    const outcomes = await crm(fetch).blockingOutcomes(RECIPIENT);

    expect(outcomes).toEqual([{ entryId: 'pe-9', outcome: 'OPT_OUT', match: 'address' }]);
    expect(calls).toHaveLength(3);
    for (const call of calls) expect(new Headers(call.init.headers).get('authorization')).toBe('Bearer test-key');

    const [methods, messages, entries] = calls.map((call) => call.body);
    expect(methods!.query).toMatch(/contactMethods\(filter: \$filter, first: 100, after: \$after\)/);
    expect(methods!.query).toMatch(/\$filter: ContactMethodFilterInput/);
    expect(methods!.variables!.filter).toEqual({
      or: [
        { name: { ilike: '%a%s%h%a%r%a%o%@gmail.com%' } },
        { name: { ilike: '%a%s%h%a%r%a%o%@googlemail.com%' } },
      ],
    });

    // Only exact key matches count: cm-x is not the same address.
    expect(messages!.query).toMatch(/\$filter: OutreachMessageFilterInput/);
    expect(messages!.variables!.filter).toEqual({ contactMethodId: { in: ['cm-1', 'cm-9'] } });

    expect(entries!.query).toMatch(/\$filter: CampaignContactFilterInput/);
    expect(entries!.query).toMatch(/\bid outcome personId\b/);
    expect(entries!.query).not.toMatch(/\b(name|stage|rationale|leadScore)\b/);
    expect(entries!.variables!.filter).toEqual({
      and: [
        { outcome: { in: ['OPT_OUT', 'BOUNCED'] } },
        { or: [{ personId: { in: ['p-1', 'p-9'] } }, { id: { in: ['pe-own', 'pe-m'] } }] },
      ],
    });
  });

  it('asks for a non-Gmail address with and without a +tag', async () => {
    const { calls, fetch } = server({});

    await crm(fetch).blockingOutcomes({ address: 'x+y@example.test', contactMethodId: 'cm-1', personId: null, pipelineEntryId: null });

    expect(calls[0]!.body.variables!.filter).toEqual({
      or: [{ name: { ilike: '%x@example.test%' } }, { name: { ilike: '%x+%@example.test%' } }],
    });
    // No person, no pipeline entry and no earlier email: there is no entry to look for.
    expect(calls).toHaveLength(2);
  });

  it('reads every page of contact methods before deciding', async () => {
    let contactPages = 0;
    const { calls, fetch } = mockFetch(({ body }) => {
      if (body.query.includes('contactMethods(')) {
        contactPages += 1;

        return contactPages === 1
          ? page('contactMethods', [{ id: 'cm-a', name: 'other@gmail.com', personId: 'p-a' }], true, 'cursor-1')
          : page('contactMethods', [{ id: 'cm-b', name: 'asharao@gmail.com', personId: 'p-b' }]);
      }
      if (body.query.includes('outreachMessages(')) return page('outreachMessages', []);

      return page('campaignContacts', [{ id: 'pe-b', personId: 'p-b', outcome: 'BOUNCED' }]);
    });

    const outcomes = await crm(fetch).blockingOutcomes(RECIPIENT);

    expect(calls[1]!.body.variables).toMatchObject({ after: 'cursor-1' });
    expect(outcomes).toEqual([{ entryId: 'pe-b', outcome: 'BOUNCED', match: 'address' }]);
  });

  it('gives up (unreachable, so nothing is sent) rather than decide on part of a long list', async () => {
    const { fetch } = mockFetch(({ body }) =>
      body.query.includes('contactMethods(')
        ? page('contactMethods', [{ id: 'cm-a', name: 'other@gmail.com', personId: null }], true, 'more')
        : page('x', []),
    );

    await expect(crm(fetch).blockingOutcomes(RECIPIENT)).rejects.toBeInstanceOf(CrmUnavailableError);
  });

  it.each([
    ['contact methods', 'contactMethods('],
    ['earlier emails', 'outreachMessages('],
    ['pipeline entries', 'campaignContacts('],
  ])('treats a refused read of %s as unreachable (a key without the new permission sends nothing)', async (_label, failing) => {
    const { fetch } = mockFetch(({ body }) => {
      if (body.query.includes(failing)) return json({ errors: [{ message: 'Forbidden', extensions: { code: 'FORBIDDEN' } }] });
      for (const key of ['contactMethods', 'outreachMessages', 'campaignContacts']) {
        if (body.query.includes(`${key}(`)) return page(key, []);
      }

      return json({});
    });

    await expect(crm(fetch).blockingOutcomes(RECIPIENT)).rejects.toBeInstanceOf(CrmUnavailableError);
  });

  it('treats a malformed list as unreachable', async () => {
    const { fetch } = mockFetch(() => json({ data: { contactMethods: { edges: 'nope' } } }));

    await expect(crm(fetch).blockingOutcomes(RECIPIENT)).rejects.toBeInstanceOf(CrmUnavailableError);
  });
});
