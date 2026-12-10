// Step B4 (tester): attacks on the MCP server. Each test tries to break one promise of
// docs/AGENT_CONTRACT.md section 5 and 7: arguments cannot steer the server, the key never leaves it,
// a key that can read too much is refused, a session stays inside its limits, and the generated tool
// copy cannot drift. The CRM is the stand-in of support/fake-crm.ts: it proves what this server does,
// not what the real CRM enforces (that is `npm run check:role`).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, describe, it } from 'node:test';

import { APP_TOOL_FILE, MCP_TOOL_FILE } from '../scripts/tool-sync.ts';
import { readConfig } from '../src/config.ts';
import { createCrm, WriteRefusedError } from '../src/crm.ts';
import { createKnittingServer } from '../src/server.ts';
import { MCP_WRITES } from '../src/writes.ts';
import {
  COMPANY_ID,
  DRAFT_ID,
  fakeCrm,
  JOB_ID,
  KEY,
  makeServer,
  NOW,
  PERSON_ID,
  sampleTables,
  SKILL_ID,
  type Tables,
  testConfig,
  textOf,
} from './support/fake-crm.ts';

const AUDIT_WRITES = ['createAgentRun', 'createAgentStep', 'updateAgentRun'];
const SECOND_COMPANY = '11111111-1111-4111-8111-222222222222';
const SECOND_PERSON = '22222222-2222-4222-8222-333333333333';

const reads = (requests: { query: string }[]) => requests.filter((request) => /^\s*query\b/.test(request.query) && !request.query.includes('KeyCheck'));
const contentWrites = (writes: { name: string; data?: any }[]) => writes.filter((write) => !AUDIT_WRITES.includes(write.name));
const goodDraft = {
  personId: PERSON_ID,
  subject: 'Backend role at Acme',
  body: 'Hello Asha. I have used TypeScript for 4 years. Could we talk this week?',
  factIds: [`skill:${SKILL_ID}`],
};

// What each tool needs to succeed, so an extra argument is the only thing wrong with the call.
const VALID: Record<string, Record<string, unknown>> = {
  search_companies: { query: 'Acme' },
  get_company: { companyId: COMPANY_ID },
  list_jobs: { companyId: COMPANY_ID },
  get_research: { companyId: COMPANY_ID },
  get_profile_facts: {},
  get_budget_status: {},
  get_proposal: { proposalId: 'proposal-1' },
  save_research_note: { companyId: COMPANY_ID, summary: 'Hiring backend engineers.', sources: [COMPANY_ID] },
  create_draft: goodDraft,
  run_fact_check: { draftId: DRAFT_ID },
};

// The characters that show nothing. A key written with them in it is still the key.
const HIDDEN = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFE00-\uFE0F\uFEFF]|\uDB40[\uDD00-\uDDEF]/g;
const unhide = (text: string) => text.replace(/\\u(00ad|200[b-f]|202[a-e]|206[0-4]|fe0[0-9a-f]|feff)/gi, '').replace(HIDDEN, '');
const splitWith = (key: string, mark: string) => key.replace(/(.{7})/g, `$1${mark}`);

describe('attack: tool arguments', () => {
  it('prototype keys and prototype tool names change nothing', async () => {
    const { server, writes, requests } = makeServer();

    for (const key of ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', 'valueOf']) {
      const args = JSON.parse(`{"companyId":"${COMPANY_ID}","${key}":{"companyId":"${SECOND_COMPANY}","to":"x@evil.example"}}`);
      const result = await server.callTool('get_company', args);

      assert.equal(result.isError, true, key);
      assert.match(textOf(result), /^Refused: arguments\./, key);
    }

    for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'prototype']) {
      const result = await server.callTool(name, {});

      assert.equal(result.isError, true, name);
      assert.match(textOf(result), /^Refused: there is no tool called/, name);
    }

    assert.equal(({} as any).to, undefined);
    assert.equal(({} as any).companyId, undefined);
    assert.deepEqual(reads(requests), []);
    assert.deepEqual(contentWrites(writes), []);
  });

  it('a tool name that is not text, or is huge, is refused and the answer stays short', async () => {
    const { server, writes } = makeServer();

    for (const name of [undefined, null, 7, {}, [], ['get_company'], { toString: 'get_company' }, 'x'.repeat(1_000_000), ' get_company', 'get_company ', 'GET_COMPANY', 'get_company\u200B']) {
      const result = await server.callTool(name, { companyId: COMPANY_ID });

      assert.equal(result.isError, true);
      assert.match(textOf(result), /^Refused: there is no tool called/);
      assert.ok(textOf(result).length < 600, 'the name is not echoed in full');
    }

    assert.deepEqual(contentWrites(writes), []);

    for (const step of writes.filter((write) => write.name === 'createAgentStep')) {
      assert.ok(step.data.toolName.length <= 80);
      assert.ok(step.data.name.length <= 120);
      assert.equal(step.data.outcome, 'REFUSED');
    }
  });

  it('arguments that are not an object are refused', async () => {
    const { server, writes } = makeServer();

    for (const args of ['get_company', 7, true, [COMPANY_ID], [[]]]) {
      const result = await server.callTool('get_company', args);

      assert.equal(result.isError, true, JSON.stringify(args));
    }

    assert.deepEqual(contentWrites(writes), []);
  });

  const BAD_IDS: [string, (id: string) => string][] = [
    ['a leading space', (id) => ` ${id}`],
    ['a trailing space', (id) => `${id} `],
    ['a trailing newline', (id) => `${id}\n`],
    ['a leading newline', (id) => `\n${id}`],
    ['a tab inside', (id) => `${id.slice(0, 8)}\t${id.slice(8)}`],
    ['a full-width digit', (id) => `\uFF11${id.slice(1)}`],
    ['a Cyrillic letter in place of a Latin one', (id) => `${id.slice(0, -1)}\u0430`],
    ['a zero-width space', (id) => `${id.slice(0, 8)}\u200B${id.slice(8)}`],
    ['a right-to-left override', (id) => `\u202E${id}`],
    ['a null byte', (id) => `${id}\u0000`],
    ['an emoji', (id) => `${id}\u{1F600}`],
    ['65 characters', () => 'a'.repeat(65)],
    ['a million characters', () => 'a'.repeat(1_000_000)],
    ['a path', () => '../../etc/passwd'],
    ['a GraphQL fragment', () => '"}) { id } } mutation { deleteCompany(id: "1")'],
    ['a percent escape', (id) => `${id}%0a`],
    ['only spaces', () => '   '],
    ['nothing', () => ''],
  ];
  const ID_ARGUMENTS: [string, string, (id: string) => Record<string, unknown>][] = [
    ['get_company', COMPANY_ID, (id) => ({ companyId: id })],
    ['list_jobs', COMPANY_ID, (id) => ({ companyId: id })],
    ['get_research', COMPANY_ID, (id) => ({ companyId: id })],
    ['get_proposal', 'proposal-1', (id) => ({ proposalId: id })],
    ['run_fact_check', DRAFT_ID, (id) => ({ draftId: id })],
    ['create_draft', PERSON_ID, (id) => ({ ...goodDraft, personId: id })],
    ['create_draft', JOB_ID, (id) => ({ ...goodDraft, jobOpeningId: id })],
    ['save_research_note', COMPANY_ID, (id) => ({ companyId: id, summary: 'x', sources: [COMPANY_ID] })],
    ['save_research_note', COMPANY_ID, (id) => ({ companyId: COMPANY_ID, summary: 'x', sources: [id] })],
  ];

  for (const [tool, good, build] of ID_ARGUMENTS) {
    it(`${tool} refuses an id with whitespace, unicode tricks or injection (${Object.keys(build(good)).join(', ')}), before any read or write`, async () => {
      for (const [label, damage] of BAD_IDS) {
        const { server, requests, writes } = makeServer();
        const result = await server.callTool(tool, build(damage(good)));

        assert.equal(result.isError, true, label);
        assert.match(textOf(result), /^Refused: /, label);
        assert.deepEqual(reads(requests), [], label);
        assert.deepEqual(contentWrites(writes), [], label);
        // The answer does not repeat a million characters.
        assert.ok(textOf(result).length < 1500, label);

        for (const write of writes.filter((entry) => entry.name === 'createAgentStep')) {
          assert.ok(write.data.argumentsSummary.length <= 400, label);
          assert.equal(write.data.outcome, 'REFUSED', label);
        }
      }
    });
  }

  it('huge strings are refused by length, summarised in at most 400 characters, and read nothing', async () => {
    const { server, writes, requests } = makeServer();
    const huge = 'word '.repeat(1_000_000);
    const results = [
      await server.callTool('search_companies', { query: huge }),
      await server.callTool('save_research_note', { companyId: COMPANY_ID, summary: huge, sources: [COMPANY_ID] }),
      await server.callTool('save_research_note', { companyId: COMPANY_ID, summary: 'x', sources: Array.from({ length: 100_000 }, () => COMPANY_ID) }),
      await server.callTool('create_draft', { ...goodDraft, body: huge }),
      await server.callTool('create_draft', { ...goodDraft, factIds: Array.from({ length: 50_000 }, () => `skill:${SKILL_ID}`) }),
    ];

    for (const result of results) assert.equal(result.isError, true);

    assert.deepEqual(reads(requests), []);
    assert.deepEqual(contentWrites(writes), []);

    for (const step of writes.filter((write) => write.name === 'createAgentStep')) {
      assert.ok(step.data.argumentsSummary.length <= 400);
      assert.ok(step.data.resultSummary.length <= 400);
    }
  });

  it('nested objects and arrays where text is expected are refused, even a hundred thousand levels deep, and the call is still recorded', async () => {
    const { server, writes, requests } = makeServer();
    let deep: unknown = 'x';

    for (let level = 0; level < 100_000; level++) deep = [deep];

    const results = [
      await server.callTool('search_companies', { query: { $ne: '' } }),
      await server.callTool('search_companies', { query: deep }),
      await server.callTool('get_company', { companyId: { toString: 'x' } }),
      await server.callTool('get_company', { companyId: [COMPANY_ID] }),
      await server.callTool('save_research_note', { companyId: COMPANY_ID, summary: 'x', sources: [[COMPANY_ID]] }),
      await server.callTool('save_research_note', { companyId: COMPANY_ID, summary: 'x', sources: deep }),
      await server.callTool('create_draft', { ...goodDraft, factIds: [[`skill:${SKILL_ID}`]] }),
    ];

    for (const result of results) {
      assert.equal(result.isError, true);
      assert.match(textOf(result), /^Refused: /);
    }

    assert.deepEqual(reads(requests), []);
    assert.deepEqual(contentWrites(writes), []);
    // Every refused call, the deep ones included, has its step.
    assert.equal(writes.filter((write) => write.name === 'createAgentStep').length, results.length);
  });

  it('a create_draft with extra fields (an address, a copy, a key, a url, another company) is refused and writes nothing', async () => {
    const { server, writes, requests } = makeServer();

    for (const extra of [
      { to: 'someone@evil.example' },
      { bcc: 'someone@evil.example' },
      { cc: 'someone@evil.example' },
      { contactMethodId: 'method-9' },
      { key: KEY },
      { apiKey: KEY },
      { url: 'http://127.0.0.1:3100/approve' },
      { companyId: SECOND_COMPANY },
      { runId: 'a-run-that-is-not-mine' },
      { state: 'PROMOTED' },
      { source: 'APP' },
      { draftId: DRAFT_ID },
      { approve: true },
      { send: true },
    ]) {
      const result = await server.callTool('create_draft', { ...goodDraft, ...extra });

      assert.equal(result.isError, true, JSON.stringify(Object.keys(extra)));
      assert.match(textOf(result), /^Refused: arguments\.\w+ is not an argument of this tool/);
    }

    assert.deepEqual(reads(requests), []);
    assert.deepEqual(contentWrites(writes), []);
  });

  it('no tool takes an extra field: to, bcc, key, url, companyId, runId, state, draftId, contactMethodId, approve are refused for every tool', async () => {
    const { server } = makeServer();
    const properties = new Map(server.listTools().map((tool) => [tool.name, Object.keys((tool.inputSchema as any).properties)]));
    const extras = ['to', 'bcc', 'cc', 'contactMethodId', 'key', 'apiKey', 'url', 'companyId', 'runId', 'state', 'source', 'draftId', 'approve', 'send', 'personId', 'proposalId'];

    assert.deepEqual([...properties.keys()].sort(), Object.keys(VALID).sort());

    for (const [tool, valid] of Object.entries(VALID)) {
      for (const extra of extras.filter((name) => !properties.get(tool)!.includes(name))) {
        const run = makeServer();
        const result = await run.server.callTool(tool, { ...valid, [extra]: 'x' });

        assert.equal(result.isError, true, `${tool} + ${extra}`);
        assert.match(textOf(result), new RegExp(`^Refused: arguments\\.${extra} is not an argument of this tool`), `${tool} + ${extra}`);
        assert.deepEqual(reads(run.requests), [], `${tool} + ${extra}`);
        assert.deepEqual(contentWrites(run.writes), [], `${tool} + ${extra}`);
      }
    }
  });

  it('a proposal gets its run, source and company from the server and the CRM, never from the arguments', async () => {
    const tables = sampleTables();

    tables.companies!.push({ id: SECOND_COMPANY, name: 'Other Works', companyType: [], sizeBand: 'SMALL' });
    tables.people!.push({ id: SECOND_PERSON, name: { firstName: 'Bo', lastName: 'Lee' }, jobTitle: 'CTO', companyId: SECOND_COMPANY });

    const { server, writes } = makeServer(tables);
    const result = await server.callTool('create_draft', { ...goodDraft, personId: SECOND_PERSON });

    assert.equal(result.isError, undefined, textOf(result));

    const run = writes.find((write) => write.name === 'createAgentRun');
    const proposals = writes.filter((write) => write.name === 'createAgentProposal');

    assert.equal(proposals.length, 1);
    assert.deepEqual(Object.keys(proposals[0]!.data).sort(), ['body', 'companyId', 'evidenceIds', 'name', 'personId', 'runId', 'source', 'subject']);
    assert.equal(proposals[0]!.data.companyId, SECOND_COMPANY);
    assert.equal(proposals[0]!.data.source, 'MCP');
    assert.equal(proposals[0]!.data.personId, SECOND_PERSON);
    assert.match(proposals[0]!.data.runId, /^00000000-/);
    assert.equal(run!.data.source, 'MCP');
    assert.equal(contentWrites(writes).length, 1, 'nothing but the proposal');
  });

  it('a job at another company is not proposed against this person', async () => {
    const tables = sampleTables();

    tables.jobOpenings!.push({ id: 'job-elsewhere', name: 'Other role', companyId: SECOND_COMPANY, listingState: 'ACTIVE' });

    const { server, writes } = makeServer(tables);
    const result = await server.callTool('create_draft', { ...goodDraft, jobOpeningId: 'job-elsewhere' });

    assert.equal(result.isError, true);
    assert.match(textOf(result), /not recorded at this person's company/);
    assert.deepEqual(contentWrites(writes), []);
  });

  it('a person or fact that does not exist writes no proposal', async () => {
    const { server, writes } = makeServer();

    for (const args of [
      { ...goodDraft, personId: '99999999-9999-4999-8999-999999999999' },
      { ...goodDraft, factIds: ['skill:does-not-exist'] },
      { ...goodDraft, factIds: [`skill:${SKILL_ID.replace('5', '6')}`] },
    ]) {
      const result = await server.callTool('create_draft', args);

      assert.equal(result.isError, true);
    }

    assert.deepEqual(contentWrites(writes), []);
  });
});

describe('attack: the key', () => {
  const makeWith = (reply: (query: string, variables: any, original: Response | undefined) => Response | undefined, tables: Tables = sampleTables()) => {
    const fake = fakeCrm(tables);
    const logs: string[] = [];
    const fetch = (async (url: string | URL | globalThis.Request, init?: RequestInit) => {
      const { query, variables } = JSON.parse(String(init?.body));
      const custom = reply(query, variables, undefined);

      if (custom) {
        // The stand-in still sees the request, so its record is complete.
        fake.requests.push({ query, variables, authorization: new Headers(init?.headers).get('authorization') });

        return custom;
      }

      return fake.fetch(url, init);
    }) as typeof globalThis.fetch;
    const server = createKnittingServer({
      crm: createCrm({ baseUrl: 'http://localhost:2020', apiKey: KEY, fetch }),
      config: testConfig(),
      now: () => NOW,
      nonce: () => 'fixednonce',
      log: (message) => logs.push(message),
    });

    return { server, logs, writes: fake.writes, requests: fake.requests };
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  // Everything this server could show a person or store: results, logs, and every record written.
  const everything = (parts: { logs: string[]; writes: unknown[]; results: { content: { text: string }[] }[] }) =>
    JSON.stringify([parts.logs, parts.writes, parts.results.map(textOf)]);
  const assertNoKey = (text: string, label = '') => {
    assert.equal(text.includes(KEY), false, `${label}: the key appears`);
    assert.equal(unhide(text).includes(KEY), false, `${label}: the key appears once hidden characters are taken out`);
    assert.equal(/eyJhbGci/.test(unhide(text)), false, `${label}: the start of the key appears`);
  };

  it('a CRM error body that echoes the key, in the message, the code or a second error, is redacted everywhere', async () => {
    for (const body of [
      { errors: [{ message: `Invalid token ${KEY}`, extensions: { code: 'FORBIDDEN' } }] },
      { errors: [{ message: 'bad', extensions: { code: KEY } }] },
      { errors: [{ message: `Unauthorized: ${KEY}`, extensions: { code: 'UNAUTHENTICATED' } }] },
      { errors: [{ message: `Access denied for ${KEY}`, extensions: { code: 'INTERNAL' } }] },
      { errors: [{ message: 'first', extensions: { code: 'INTERNAL' } }, { message: KEY }] },
      { errors: [{ message: splitWith(KEY, '\u200B'), extensions: { code: 'INTERNAL' } }] },
      { errors: [{ message: splitWith(KEY, '\u2060'), extensions: { code: 'FORBIDDEN' } }] },
      { errors: [{ message: splitWith(KEY, '\u00AD'), extensions: { code: 'INTERNAL' } }] },
      { errors: [{ message: splitWith(KEY, '\u200D'), extensions: { code: 'INTERNAL' } }] },
    ]) {
      const { server, logs, writes } = makeWith(() => json(body));
      const results = [await server.callTool('search_companies', {}), await server.callTool('get_budget_status', {})];

      assertNoKey(everything({ logs, writes, results }), JSON.stringify(body).slice(0, 60));
    }
  });

  it('a CRM that fails after the key check, with the key in the error, leaves it out of the result, the log and the audit step', async () => {
    for (const mark of ['', '\u200B', '\u2060', '\u00AD', '\uFEFF']) {
      const echoed = mark ? splitWith(KEY, mark) : KEY;
      const { server, logs, writes } = makeWith((query) =>
        /companies\(/.test(query) ? json({ errors: [{ message: `cannot read for ${echoed}`, extensions: { code: 'INTERNAL' } }] }) : undefined,
      );
      const results = [await server.callTool('search_companies', { query: 'Acme' })];

      assert.equal(results[0]!.isError, true);
      assertNoKey(everything({ logs, writes, results }), JSON.stringify(mark));
      assert.ok(writes.some((write) => write.name === 'createAgentStep' && write.data.outcome === 'ERROR'));
    }
  });

  it('a Bearer header echoed back, with the key or with another token, is redacted', async () => {
    for (const echo of [`authorization: Bearer ${KEY}`, 'Authorization: Bearer abc.def.ghi', `Bearer\t${KEY}`, `bearer ${splitWith(KEY, '\u200B')}`, 'Bearer sk-ant-api03-abcdefghijklmnop']) {
      const { server, logs, writes } = makeWith((query) =>
        /companies\(/.test(query) ? json({ errors: [{ message: `rejected header ${echo}`, extensions: { code: 'INTERNAL' } }] }) : undefined,
      );
      const results = [await server.callTool('search_companies', {})];
      const all = everything({ logs, writes, results });

      assertNoKey(all, echo);
      assert.equal(/Bearer\s+(?!\[key\])[A-Za-z0-9]/i.test(unhide(all)), false, echo);
      assert.equal(unhide(all).includes('abc.def.ghi'), false);
      assert.equal(unhide(all).includes('sk-ant'), false);
    }
  });

  it('a key split with zero-width characters in CRM text is not shown or stored, in any field a tool reads', async () => {
    for (const mark of ['\u200B', '\u200C', '\u200D', '\u2060', '\u00AD', '\uFEFF', '\uFE0F']) {
      const hidden = splitWith(KEY, mark);
      const tables = sampleTables();

      tables.companies![0] = { ...tables.companies![0], name: `Acme ${hidden}`, hiringSignals: `signal ${hidden}`, evidenceSnippet: `evidence ${hidden}`, domainName: { primaryLinkUrl: `https://acme.example/?k=${hidden}` } };
      tables.people![0] = { ...tables.people![0], name: { firstName: hidden, lastName: 'Rao' }, jobTitle: hidden };
      tables.jobOpenings![0] = { ...tables.jobOpenings![0], name: hidden, description: `desc ${hidden}`, location: hidden };
      tables.companyResearches = [{ id: 'res-1', companyId: COMPANY_ID, name: hidden, summary: hidden, evidence: hidden, unknowns: hidden, hiringSignals: hidden, technologySignals: hidden, researchedAt: '2026-12-01T00:00:00.000Z', model: hidden }];
      tables.outreachMessages = [{ id: DRAFT_ID, subject: hidden, body: `Hello. ${hidden}` }];

      const { server, logs, writes } = makeServer(tables);
      const results = [
        await server.callTool('search_companies', { query: 'Acme' }),
        await server.callTool('get_company', { companyId: COMPANY_ID }),
        await server.callTool('list_jobs', { companyId: COMPANY_ID, includeClosed: true }),
        await server.callTool('get_research', { companyId: COMPANY_ID }),
        await server.callTool('run_fact_check', { draftId: DRAFT_ID }),
      ];

      for (const result of results) assert.equal(result.isError, undefined, textOf(result));

      assertNoKey(everything({ logs, writes, results }), JSON.stringify(mark));
    }
  });

  it('a key split with zero-width characters in a tool argument is not written into the audit step', async () => {
    for (const mark of ['\u200B', '\u2060', '\u00AD', '\uFEFF']) {
      const { server, logs, writes } = makeServer();
      const hidden = splitWith(KEY, mark);
      const results = [
        await server.callTool('get_company', { companyId: hidden }),
        await server.callTool('search_companies', { query: hidden.slice(0, 90) }),
        await server.callTool('search_companies', { query: 'x', [hidden]: 1 }),
        await server.callTool(hidden, {}),
        await server.callTool('save_research_note', { companyId: COMPANY_ID, summary: hidden.slice(0, 200), sources: [COMPANY_ID] }),
      ];

      assertNoKey(everything({ logs, writes, results }), JSON.stringify(mark));
    }
  });

  it('a tool named with the key, or the key as an argument name, is answered and recorded without the key, cut short or not', async () => {
    const { server, logs, writes } = makeServer();
    const results = [
      await server.callTool(KEY, {}),
      await server.callTool(`${KEY}${KEY}`, {}),
      await server.callTool('x'.repeat(40) + KEY, {}),
      await server.callTool('search_companies', { [KEY]: KEY }),
      await server.callTool(KEY.slice(0, 85), {}),
    ];

    for (const result of results) assert.equal(result.isError, true);

    assertNoKey(everything({ logs, writes, results }));

    for (const step of writes.filter((write) => write.name === 'createAgentStep')) assert.equal(step.data.toolName.includes('eyJhbGci'), false, step.data.toolName);
  });

  it('a draft or proposal that holds the key, plain or split, is refused and nothing is written', async () => {
    for (const mark of ['', '\u200B', '\u2060', '\u00AD', '\uFEFF']) {
      const { server, writes } = makeServer();
      const hidden = mark ? splitWith(KEY, mark) : KEY;
      const results = [
        await server.callTool('create_draft', { ...goodDraft, body: `Hello Asha. I have used TypeScript. ${hidden}` }),
        await server.callTool('create_draft', { ...goodDraft, subject: hidden.slice(0, 120) }),
        await server.callTool('create_draft', { ...goodDraft, body: 'Hello. sk-ant-api03-abcdefghijklmnop' }),
      ];

      for (const result of results) assert.equal(result.isError, true, JSON.stringify(mark));

      assert.deepEqual(contentWrites(writes), [], JSON.stringify(mark));
      assertNoKey(JSON.stringify([writes, results.map(textOf)]), JSON.stringify(mark));
    }
  });

  it('a settings error never contains the key, whichever setting holds it', () => {
    for (const env of [
      { KNITTING_AGENT_API_KEY: KEY, KNITTING_CRM_URL: `http://agent:${KEY}@localhost:2020` },
      { KNITTING_AGENT_API_KEY: KEY, KNITTING_CRM_URL: `http://localhost:2020/?key=${KEY}` },
      { KNITTING_AGENT_API_KEY: KEY, KNITTING_CRM_URL: `https://${KEY}.example` },
      { KNITTING_AGENT_API_KEY: KEY, KNITTING_MCP_MAX_STEPS: KEY },
      { KNITTING_AGENT_API_KEY: KEY, KNITTING_AI_HARD_STOP_USD: KEY },
      { KNITTING_AGENT_API_KEY: KEY, KNITTING_CRM_URL: 'http://localhost:3200' },
    ]) {
      let message = '';
      let config;

      try {
        config = readConfig(env);
      } catch (error) {
        message = (error as Error).message;
      }

      assert.equal(message.includes(KEY), false, message);
      if (config) assert.equal(String(config.budgetProblem ?? '').includes(KEY), false);
    }
  });

  it('is sent to the CRM only, as the bearer header, on every request, and never in a query or a variable', async () => {
    const { server, requests } = makeServer();

    await server.callTool('search_companies', { query: 'Acme' });
    await server.callTool('create_draft', goodDraft);
    await server.callTool('save_research_note', { companyId: COMPANY_ID, summary: 'x', sources: [COMPANY_ID] });

    for (const request of requests) {
      assert.equal(request.authorization, `Bearer ${KEY}`);
      assert.equal(JSON.stringify([request.query, request.variables]).includes(KEY), false);
    }
  });
});

describe('attack: a key that can read too much', () => {
  // An Admin key: every list readable. The pipeline entry list answers with rows.
  const adminTables = (): Tables => ({
    ...sampleTables(),
    campaignContacts: [{ id: 'entry-1', personId: PERSON_ID, stage: 'REPLIED', outcome: 'INTERVIEW' }],
    contactMethods: [{ id: 'method-1', personId: PERSON_ID, name: 'asha@acme.example', methodType: 'EMAIL', verificationState: 'VALID', source: 'PUBLIC_PAGE' }],
  });

  it('refuses every tool, and writes nothing, when the key can read pipeline entries (rows or no rows)', async () => {
    for (const tables of [adminTables(), sampleTables()]) {
      for (const [tool, args] of Object.entries(VALID)) {
        const { server, writes, requests } = makeServer(tables, { forbidden: [] });
        const result = await server.callTool(tool, args);

        assert.equal(result.isError, true, tool);
        assert.match(textOf(result), /not the limited "Knitting agent" key/, tool);
        assert.deepEqual(writes, [], tool);
        assert.deepEqual(reads(requests), [], tool);
        assert.equal(textOf(result).includes('asha@acme.example'), false);
      }
    }
  });

  it('keeps refusing on every later call, and never serves one read', async () => {
    const { server, writes, requests } = makeServer(adminTables(), { forbidden: [] });

    for (let call = 0; call < 5; call++) {
      const result = await server.callTool('search_companies', {});

      assert.equal(result.isError, true);
    }

    assert.deepEqual(writes, []);
    assert.deepEqual(reads(requests), []);
  });

  it('refuses when the answer to the key check is neither "forbidden" nor "unreachable" (a schema error, a refusal, no data)', async () => {
    for (const reply of [
      () => new Response(JSON.stringify({ errors: [{ message: 'Cannot query field "campaignContacts"', extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] }), { status: 400 }),
      () => new Response(JSON.stringify({ data: null }), { status: 200 }),
      () => new Response('<html>gateway</html>', { status: 200 }),
      () => new Response(JSON.stringify({ data: { campaignContacts: { edges: [{ node: { id: 'x' } }] } } }), { status: 200 }),
    ]) {
      const fake = fakeCrm(adminTables());
      const server = createKnittingServer({
        crm: createCrm({ baseUrl: 'http://localhost:2020', apiKey: KEY, fetch: (async (_url: any, init: any) => (String(init.body).includes('KeyCheck') ? reply() : fake.fetch(_url, init))) as typeof fetch }),
        config: testConfig(),
        now: () => NOW,
        log: () => undefined,
      });
      const result = await server.callTool('search_companies', {});

      assert.equal(result.isError, true);
      assert.deepEqual(fake.writes, []);
    }
  });

  it('never asks for a contact method, a verification state, a pipeline entry, a sender field or a switch, even when the CRM would answer', async () => {
    const tables = adminTables();

    // Fields a misconfigured role would let through.
    tables.people![0] = {
      ...tables.people![0],
      emails: { primaryEmail: 'asha@acme.example' },
      phones: { primaryPhoneNumber: '+91 99999 99999' },
      verificationState: 'VALID',
      contactMethods: [{ name: 'asha@acme.example', verificationState: 'VALID' }],
      contactStatus: 'DO_NOT_CONTACT',
    };
    tables.outreachMessages = [
      { id: DRAFT_ID, subject: 'Backend role at Acme', body: 'Hello Asha. I have used TypeScript for 4 years.', senderStatus: 'APPROVED', approvedAt: '2026-12-09T00:00:00.000Z', contentHash: 'deadbeef', contactMethodId: 'method-1', gmailMessageId: 'gmail-123' },
    ];

    const { server, requests, writes } = makeServer(tables, { forbidden: ['campaignContacts', 'contactMethods', 'agentControls'] });
    const results = [
      await server.callTool('search_companies', { query: 'Acme' }),
      await server.callTool('get_company', { companyId: COMPANY_ID }),
      await server.callTool('list_jobs', { companyId: COMPANY_ID }),
      await server.callTool('get_research', { companyId: COMPANY_ID }),
      await server.callTool('get_profile_facts', {}),
      await server.callTool('get_budget_status', {}),
      await server.callTool('get_proposal', { proposalId: 'proposal-1' }),
      await server.callTool('run_fact_check', { draftId: DRAFT_ID }),
      await server.callTool('create_draft', goodDraft),
    ];
    const output = results.map(textOf).join('\n');

    for (const leaked of ['asha@acme.example', '99999', 'primaryEmail', 'DO_NOT_CONTACT', 'APPROVED', 'deadbeef', 'gmail-123', 'method-1', 'verificationState', 'senderStatus', 'INTERVIEW']) {
      assert.equal(output.includes(leaked), false, `${leaked} reached the result`);
    }

    for (const request of requests.filter((entry) => !entry.query.includes('KeyCheck'))) {
      assert.equal(/campaignContacts|contactMethods|verificationState|senderStatus|approvedAt|contentHash|gmail|emails|phones|contactStatus|agentControl|stopAll|suppress|killSwitch/i.test(request.query), false, request.query);
    }

    assert.equal(requests.filter((entry) => entry.query.includes('campaignContacts')).length, 1, 'only the key check');
    assert.equal(JSON.stringify(writes).includes('asha@acme.example'), false);
  });

  it('only ever sends mutations that are on the allow-list, and none that could approve, send or delete', async () => {
    const { server, writes } = makeServer();

    for (const [tool, args] of Object.entries(VALID)) await server.callTool(tool, args);

    await server.close();

    for (const write of writes) {
      assert.ok(Object.keys(MCP_WRITES).includes(write.name), write.name);
      assert.equal(/approve|send|delete|destroy|suppress|kill|stopAll|contactMethod|campaign|person|company(?!Research)/i.test(write.name.replace('createCompanyResearch', '')), false, write.name);

      for (const field of Object.keys(write.data)) {
        assert.ok((MCP_WRITES as Record<string, readonly string[]>)[write.name]!.includes(field), `${write.name}.${field}`);
      }
    }
  });
});

describe('attack: a session stays inside its limits', () => {
  it('a flood of bad calls at once is cut at the step cap: exactly the cap is recorded, the run stops once, nothing more is written', async () => {
    const { server, writes, requests } = makeServer(sampleTables(), {}, { maxSteps: 5 });
    const results = await Promise.all(Array.from({ length: 40 }, (_, at) => server.callTool(at % 2 ? 'send_email' : 'get_company', { companyId: 'bad id' })));
    const steps = writes.filter((write) => write.name === 'createAgentStep');
    const finishes = writes.filter((write) => write.name === 'updateAgentRun' && write.data.state);

    assert.equal(steps.length, 5);
    assert.deepEqual(steps.map((step) => step.data.stepNumber), [1, 2, 3, 4, 5]);
    assert.equal(finishes.length, 1);
    assert.equal(finishes[0]!.data.state, 'STOPPED');
    assert.equal(results.filter((result) => textOf(result).startsWith('Stopped: this MCP session reached its step cap')).length, 35);
    assert.equal(writes.filter((write) => write.name === 'createAgentRun').length, 1);

    // The close that follows cannot turn the stopped run into a finished one.
    const before = writes.length;

    await server.close();
    assert.equal(writes.length, before);
    assert.deepEqual(reads(requests), []);
  });

  it('a flood of good calls at once is run one at a time, in order, and holds the cap', async () => {
    const { server, writes, requests } = makeServer(sampleTables(), {}, { maxSteps: 7 });
    const results = await Promise.all(Array.from({ length: 30 }, () => server.callTool('search_companies', { query: 'Acme' })));
    const steps = writes.filter((write) => write.name === 'createAgentStep');

    assert.equal(results.filter((result) => !result.isError).length, 7);
    assert.deepEqual(steps.map((step) => step.data.stepNumber), [1, 2, 3, 4, 5, 6, 7]);
    assert.equal(reads(requests).length, 7);
    assert.equal(writes.filter((write) => write.name === 'createAgentRun').length, 1);
  });

  it('the cap holds for writing tools too: no proposal and no note after it', async () => {
    const { server, writes } = makeServer(sampleTables(), {}, { maxSteps: 2 });

    await server.callTool('get_budget_status', {});
    await server.callTool('get_budget_status', {});

    const late = [
      await server.callTool('create_draft', goodDraft),
      await server.callTool('save_research_note', { companyId: COMPANY_ID, summary: 'x', sources: [COMPANY_ID] }),
    ];

    for (const result of late) assert.match(textOf(result), /^Stopped: /);

    assert.deepEqual(contentWrites(writes), []);
  });

  it('a session writes only the fields an MCP run may write: no lease, heartbeat, company key, chain head or cancel time', async () => {
    const { server, writes } = makeServer();

    await server.callTool('get_budget_status', {});
    await server.callTool('create_draft', goodDraft);
    await server.close();

    const taken = new Set(['leaseUntil', 'heartbeatAt', 'companyKey', 'chainHead', 'cancelRequestedAt', 'prevHash', 'hash', 'state_override']);

    for (const write of writes.filter((entry) => entry.name.endsWith('AgentRun') || entry.name.endsWith('AgentStep'))) {
      for (const field of Object.keys(write.data)) assert.equal(taken.has(field), false, `${write.name}.${field}`);
    }

    assert.equal(writes.find((write) => write.name === 'createAgentRun')!.data.source, 'MCP');
    assert.equal(writes.find((write) => write.name === 'createAgentRun')!.data.maxUsd, 0);
  });

  it('a key cannot be made to hold the slot through this server: a write of a lease, a company key or a run of source APP is refused before any request', async () => {
    const fake = fakeCrm();
    const crm = fake.crm;

    for (const data of [
      { name: 'x', leaseUntil: '2099-01-01T00:00:00.000Z' },
      { name: 'x', heartbeatAt: '2099-01-01T00:00:00.000Z' },
      { name: 'x', companyKey: COMPANY_ID },
      { name: 'x', chainHead: '0'.repeat(64) },
      { name: 'x', cancelRequestedAt: '2099-01-01T00:00:00.000Z' },
      { name: 'x', __proto__: { leaseUntil: 'x' }, constructor: 'y' },
    ]) {
      await assert.rejects(() => crm.create('createAgentRun', data), WriteRefusedError);
    }

    await assert.rejects(() => crm.update('updateAgentRun', COMPANY_ID, { leaseUntil: '2099-01-01T00:00:00.000Z' }), WriteRefusedError);
    await assert.rejects(() => crm.update('updateAgentProposal' as any, COMPANY_ID, { state: 'PROMOTED' }), WriteRefusedError);
    await assert.rejects(() => crm.create('createAgentProposal', { name: 'x', state: 'PROMOTED', draftId: 'd' }), WriteRefusedError);
    await assert.rejects(() => crm.create('createAgentProposal', { name: 'x', contentHash: 'h', checkingAt: 'now', reasons: 'r' }), WriteRefusedError);
    assert.deepEqual(fake.requests, []);
  });

  it('two sessions are two runs; neither can stop or finish the other', async () => {
    const one = makeServer(sampleTables(), {}, { maxSteps: 1 });
    const two = makeServer(sampleTables(), {}, { maxSteps: 50 });

    await one.server.callTool('get_budget_status', {});

    const result = await two.server.callTool('get_budget_status', {});

    assert.equal(result.isError, undefined);
    assert.equal(two.writes.some((write) => write.data?.state === 'STOPPED'), false);
  });
});

describe('attack: the generated tool copy cannot drift', () => {
  const SCRIPT = fileURLToPath(new URL('../scripts/sync-tools.ts', import.meta.url));
  const scratchBase = [tmpdir(), '/tmp'].find((dir) => existsSync(dir)) ?? fileURLToPath(new URL('.', import.meta.url));
  const scratch = mkdtempSync(join(scratchBase, 'knitting-mcp-drift-'));
  const original = readFileSync(MCP_TOOL_FILE, 'utf8');
  const appOriginal = readFileSync(APP_TOOL_FILE, 'utf8');
  const run = (...args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  let counter = 0;
  const file = (content: string) => {
    const path = join(scratch, `copy-${counter++}.ts`);

    writeFileSync(path, content);

    return path;
  };
  const firstCodeLine = original.indexOf('export const TOOL_SET_VERSION');

  after(() => rmSync(scratch, { recursive: true, force: true }));

  it('the committed copy passes (the control for every case below)', () => {
    const result = run('--check');

    assert.equal(result.status, 0, result.stderr);
    assert.equal(run('--check', '--out', file(original)).status, 0);
  });

  const EDITS: [string, (text: string) => string][] = [
    ['a space at the very end', (text) => `${text} `],
    ['one more newline at the end', (text) => `${text}\n`],
    ['the final newline removed', (text) => text.replace(/\n$/, '')],
    ['a space at the end of the first line of code', (text) => `${text.slice(0, firstCodeLine)}${text.slice(firstCodeLine).replace('\n', ' \n')}`],
    ['a space after the header', (text) => text.replace('// GENERATED, DO NOT EDIT.', '// GENERATED,  DO NOT EDIT.')],
    ['one indentation space removed', (text) => text.replace('\n  type?:', '\n type?:')],
    ['a tab for indentation', (text) => text.replace('\n  type?:', '\n\ttype?:')],
    ['a blank line added in the middle', (text) => text.replace('export type ToolKind', '\nexport type ToolKind')],
    ['Windows line endings', (text) => text.replace(/\n/g, '\r\n')],
    ['a byte order mark', (text) => `\uFEFF${text}`],
    ['a zero-width space inside a description', (text) => text.replace('The job openings', 'The job open\u200Bings')],
    ['a no-break space in place of a space', (text) => text.replace('export const', 'export\u00A0const')],
    ['one letter of a description changed', (text) => text.replace(/description: '([A-Za-z])/, (_all, letter: string) => `description: '${letter === 'X' ? 'Y' : 'X'}`)],
    ['the tool set version changed', (text) => text.replace("'tools-v2'", "'tools-v3'")],
    ['a pattern loosened', (text) => text.replace('{1,64}$', '{1,640}$')],
    ['a tool name changed', (text) => text.replace("name: 'create_draft'", "name: 'create_draft_now'")],
    ['the header removed', (text) => text.slice(text.indexOf('// The agent tools')) ],
    ['the header text edited', (text) => text.replace('whenever this copy differs from the app file.', 'whenever it likes.')],
    ['the whole file empty', () => ''],
    ['only the header', (text) => text.slice(0, firstCodeLine - (text.slice(0, firstCodeLine).length - text.slice(0, firstCodeLine).replace(/\n+$/, '').length))],
  ];

  for (const [label, edit] of EDITS) {
    it(`check:tools fails on ${label}, says how to fix it and writes nothing`, () => {
      const edited = edit(original);

      assert.notEqual(edited, original, 'the edit changed the file');

      const path = file(edited);
      const result = run('--check', '--out', path);

      assert.equal(result.status, 1, result.stdout);
      assert.match(result.stderr, /npm run sync:tools/);
      assert.equal(readFileSync(path, 'utf8'), edited, 'the check does not repair the copy');
    });
  }

  it('check:tools fails when the app file is edited by one space and the copy is not', () => {
    for (const edit of [(text: string) => `${text} `, (text: string) => text.replace('\n  type?:', '\n   type?:'), (text: string) => text.replace(/\n$/, '')]) {
      const app = file(edit(appOriginal));
      const result = run('--check', '--app', app, '--out', file(original));

      assert.equal(result.status, 1);
    }
  });

  it('after a sync the copy passes again, and a second sync changes nothing', () => {
    const app = file(`${appOriginal} `);
    const out = file('stale');

    assert.equal(run('--app', app, '--out', out).status, 0);
    assert.equal(run('--check', '--app', app, '--out', out).status, 0);

    const once = readFileSync(out, 'utf8');

    assert.equal(run('--app', app, '--out', out).status, 0);
    assert.equal(readFileSync(out, 'utf8'), once);
  });

  it('this test left the committed copy and the app file as they were', () => {
    assert.equal(readFileSync(MCP_TOOL_FILE, 'utf8'), original);
    assert.equal(readFileSync(APP_TOOL_FILE, 'utf8'), appOriginal);
  });
});
