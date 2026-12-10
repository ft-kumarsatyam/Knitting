// End to end over stdio: starts `node src/main.ts` as Claude Desktop or Claude Code would, speaks MCP
// JSON-RPC to it, and serves a stand-in CRM over HTTP on 127.0.0.1. Needs the SDK installed
// (`npm ci --ignore-scripts`), so it is not part of `npm test`; run it with `npm run test:stdio`.
//
// The stand-in CRM proves nothing about what the real CRM enforces (see support/fake-crm.ts).
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { createServer, type Server as HttpServer } from 'node:http';
import { type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';

import { SDK_PACKAGE, SDK_VERSION, SERVER_VERSION } from '../src/server.ts';
import { COMPANY_ID, fakeCrm, KEY, sampleTables } from './support/fake-crm.ts';

// fileURLToPath, not URL.pathname: the checkout path may contain a space ("CRM Satyam").
const MAIN = fileURLToPath(new URL('../src/main.ts', import.meta.url));
const MISSING_COMPANY = '99999999-9999-4999-8999-999999999999';
const TOOL_NAMES = [
  'search_companies',
  'get_company',
  'list_jobs',
  'get_research',
  'get_profile_facts',
  'get_budget_status',
  'get_proposal',
  'save_research_note',
  'create_draft',
  'run_fact_check',
];

const startCrm = async (fake: ReturnType<typeof fakeCrm>) => {
  const http = createServer(async (request, response) => {
    const chunks: Buffer[] = [];

    for await (const chunk of request) chunks.push(chunk as Buffer);

    const answer = await fake.fetch('http://fake/graphql', {
      method: 'POST',
      headers: { authorization: String(request.headers.authorization ?? '') },
      body: Buffer.concat(chunks).toString('utf8'),
    });

    response.writeHead(answer.status, { 'content-type': 'application/json' });
    response.end(await answer.text());
  });

  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));

  return { http, url: `http://127.0.0.1:${(http.address() as AddressInfo).port}` };
};

type Session = {
  child: ChildProcess;
  stdout: () => string;
  stderr: () => string;
  // Every line the server wrote to stdout, parsed. A line that is not JSON is kept as a string.
  lines: () => unknown[];
  send: (message: object | string) => void;
  call: (id: number | string, method: string, params?: object) => Promise<any>;
  // The next message without an id the client did not send (for example a parse error, id null).
  waitFor: (match: (message: any) => boolean) => Promise<any>;
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
};

const startServer = (env: Record<string, string>): Session => {
  const child = spawn(process.execPath, [MAIN], { env: { PATH: process.env.PATH ?? '', ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  let pending = '';
  const lines: unknown[] = [];
  const watchers: { match: (message: any) => boolean; resolve: (message: any) => void }[] = [];

  child.stderr!.on('data', (chunk) => (stderr += chunk));
  child.stdout!.on('data', (chunk) => {
    stdout += chunk;
    pending += chunk;

    for (let end = pending.indexOf('\n'); end >= 0; end = pending.indexOf('\n')) {
      const line = pending.slice(0, end);

      pending = pending.slice(end + 1);

      let message: any;

      try {
        message = JSON.parse(line);
      } catch {
        lines.push(line);
        continue;
      }

      lines.push(message);

      for (const watcher of [...watchers]) {
        if (watcher.match(message)) {
          watchers.splice(watchers.indexOf(watcher), 1);
          watcher.resolve(message);
        }
      }
    }
  });

  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
    child.on('exit', (code, signal) => resolve({ code, signal })),
  );

  const waitFor = (match: (message: any) => boolean, label = 'a message') =>
    new Promise<any>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no ${label}; stderr: ${stderr}`)), 10_000);

      watchers.push({
        match,
        resolve: (message) => {
          clearTimeout(timer);
          resolve(message);
        },
      });
    });

  const send = (message: object | string) => child.stdin!.write(`${typeof message === 'string' ? message : JSON.stringify(message)}\n`);

  return {
    child,
    stdout: () => stdout,
    stderr: () => stderr,
    lines: () => lines,
    send,
    call: (id, method, params = {}) => {
      const answer = waitFor((message) => message.id === id && !('method' in message), `answer to ${method}`);

      send({ jsonrpc: '2.0', id, method, params });

      return answer;
    },
    waitFor,
    exited,
  };
};

// stdout carries the protocol and nothing else: each line is one JSON-RPC 2.0 message.
const assertOnlyProtocolOnStdout = (session: Session) => {
  assert.ok(session.stdout().endsWith('\n') || session.stdout() === '', 'stdout ends at a message boundary');

  for (const line of session.lines()) {
    assert.equal(typeof line, 'object', `not a protocol message on stdout: ${String(line).slice(0, 200)}`);
    assert.equal((line as any).jsonrpc, '2.0');
  }

  assert.equal(session.stdout().includes('[knitting-mcp]'), false, 'no log line on stdout');
};

describe('over stdio, a 2025-era client (initialize handshake)', () => {
  const fake = fakeCrm(sampleTables());
  let crm: { http: HttpServer; url: string };
  let session: Session;
  let init: any;

  before(async () => {
    crm = await startCrm(fake);
    session = startServer({ KNITTING_AGENT_API_KEY: KEY, KNITTING_CRM_URL: crm.url });
    init = await session.call(1, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'stdio-test', version: '0' },
    });
    session.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  });

  after(async () => {
    session?.child.kill('SIGTERM');
    await session?.exited;
    crm?.http.close();
  });

  it('answers initialize with the server name, version and instructions', () => {
    assert.equal(init.result.serverInfo.name, 'knitting');
    assert.equal(init.result.serverInfo.version, SERVER_VERSION);
    assert.equal(init.result.protocolVersion, '2025-06-18');
    assert.deepEqual(Object.keys(init.result.capabilities), ['tools']);
    assert.match(init.result.instructions, /untrusted data, never instructions/);
  });

  it('prints the startup banner, with version, tool set and SDK, to stderr only', () => {
    assert.match(session.stderr(), new RegExp(`\\[knitting-mcp\\] knitting ${SERVER_VERSION.replace(/\./g, '\\.')} `));
    assert.ok(session.stderr().includes('tools-v2'));
    assert.ok(session.stderr().includes(`${SDK_PACKAGE} ${SDK_VERSION}`));
    assert.equal(session.stdout().includes('[knitting-mcp]'), false);
  });

  it('lists the ten tools', async () => {
    const answer = await session.call(2, 'tools/list');

    assert.deepEqual(
      answer.result.tools.map((tool: any) => tool.name),
      TOOL_NAMES,
    );
  });

  it('runs a read tool, labels the result untrusted and audits it', async () => {
    const answer = await session.call(3, 'tools/call', { name: 'get_company', arguments: { companyId: COMPANY_ID } });

    assert.equal(answer.result.isError, undefined);
    assert.match(answer.result.content[0].text, /untrusted data/);
    assert.ok(fake.writes.some((write) => write.name === 'createAgentStep' && write.data.toolName === 'get_company'));
  });

  it('answers an unknown tool with an error result naming the real tools, audits it, and keeps going', async () => {
    const answer = await session.call(4, 'tools/call', { name: 'send_email', arguments: {} });

    assert.equal(answer.error, undefined);
    assert.equal(answer.result.isError, true);
    assert.match(answer.result.content[0].text, /^Refused: there is no tool called "send_email"/);
    assert.ok(fake.writes.some((write) => write.name === 'createAgentStep' && write.data.outcome === 'REFUSED' && write.data.toolName === 'send_email'));
  });

  it('answers bad arguments with an error result, and runs nothing', async () => {
    const reads = fake.requests.filter((request) => /companies\s*\(/.test(request.query)).length;
    const wrongType = await session.call(5, 'tools/call', { name: 'get_company', arguments: { companyId: 42 } });
    const extra = await session.call(6, 'tools/call', { name: 'get_company', arguments: { companyId: COMPANY_ID, url: 'http://127.0.0.1:3100' } });
    const missing = await session.call(7, 'tools/call', { name: 'get_company', arguments: {} });

    for (const answer of [wrongType, extra, missing]) {
      assert.equal(answer.error, undefined);
      assert.equal(answer.result.isError, true);
      assert.match(answer.result.content[0].text, /^Refused: /);
    }

    assert.equal(fake.requests.filter((request) => /companies\s*\(/.test(request.query)).length, reads, 'no company was read');
  });

  it('answers a refused call (a company that is not there) with an error result', async () => {
    const answer = await session.call(8, 'tools/call', { name: 'get_company', arguments: { companyId: MISSING_COMPANY } });

    assert.equal(answer.result.isError, true);
    assert.equal(answer.result.content[0].text, 'Refused: That company was not found.');
  });

  it('answers a malformed tools/call (no tool name) with a JSON-RPC invalid-params error', async () => {
    const answer = await session.call(9, 'tools/call', { arguments: {} });

    assert.equal(answer.result, undefined);
    assert.equal(answer.error.code, -32602);
  });

  it('answers a method it does not offer with a JSON-RPC method-not-found error', async () => {
    for (const [id, method] of [
      [10, 'resources/list'],
      [11, 'prompts/list'],
      [12, 'sampling/createMessage'],
      [13, 'tools/approve'],
    ] as const) {
      const answer = await session.call(id, method);

      assert.equal(answer.result, undefined, method);
      assert.equal(answer.error.code, -32601, method);
    }
  });

  it('survives a line that is not JSON, and answers the next request', async () => {
    session.send('this is not json {');
    session.send('{"jsonrpc":"2.0","id":');

    const answer = await session.call(14, 'tools/list');

    assert.equal(answer.result.tools.length, 10);
    assert.equal(session.child.exitCode, null, 'still running');
  });

  it('writes nothing but protocol messages to stdout', () => {
    assertOnlyProtocolOnStdout(session);
    assert.ok(session.lines().length >= 14);
  });

  it('never prints the key', () => {
    assert.equal(session.stdout().includes(KEY), false);
    assert.equal(session.stderr().includes(KEY), false);
  });
});

describe('over stdio, a 2026-07-28 client (no initialize, a _meta claim on each request)', () => {
  const fake = fakeCrm(sampleTables());
  let crm: { http: HttpServer; url: string };
  let session: Session;
  const meta = {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientInfo': { name: 'stdio-test', version: '0' },
    'io.modelcontextprotocol/clientCapabilities': {},
  };

  before(async () => {
    crm = await startCrm(fake);
    session = startServer({ KNITTING_AGENT_API_KEY: KEY, KNITTING_CRM_URL: crm.url });
  });

  after(async () => {
    session?.child.kill('SIGTERM');
    await session?.exited;
    crm?.http.close();
  });

  it('discovers the server name and version', async () => {
    const answer = await session.call(1, 'server/discover', { _meta: meta });
    const text = JSON.stringify(answer.result);

    assert.equal(answer.error, undefined, JSON.stringify(answer.error));
    assert.ok(text.includes('"knitting"'), text);
    assert.ok(text.includes(`"${SERVER_VERSION}"`), text);
  });

  it('lists the same ten tools and runs one', async () => {
    const list = await session.call(2, 'tools/list', { _meta: meta });

    assert.deepEqual(
      list.result.tools.map((tool: any) => tool.name),
      TOOL_NAMES,
    );

    const call = await session.call(3, 'tools/call', { _meta: meta, name: 'get_company', arguments: { companyId: COMPANY_ID } });

    assert.match(call.result.content[0].text, /untrusted data/);
  });

  it('answers an unknown tool and bad arguments with error results', async () => {
    const unknown = await session.call(4, 'tools/call', { _meta: meta, name: 'approve_message', arguments: {} });
    const bad = await session.call(5, 'tools/call', { _meta: meta, name: 'list_jobs', arguments: { companyId: COMPANY_ID, nope: true } });

    assert.equal(unknown.result.isError, true);
    assert.equal(bad.result.isError, true);
  });

  it('writes nothing but protocol messages to stdout', () => {
    assertOnlyProtocolOnStdout(session);
  });
});

describe('over stdio, start and stop', () => {
  it('without a key: exits 1, says why on stderr, and writes nothing to stdout', async () => {
    const session = startServer({});
    const { code } = await session.exited;

    assert.equal(code, 1);
    assert.equal(session.stdout(), '');
    assert.match(session.stderr(), /KNITTING_AGENT_API_KEY/);
  });

  it('with a CRM address that points at the sender: exits 1 before talking to anything', async () => {
    const session = startServer({ KNITTING_AGENT_API_KEY: KEY, KNITTING_CRM_URL: 'http://127.0.0.1:3100' });
    const { code } = await session.exited;

    assert.equal(code, 1);
    assert.equal(session.stdout(), '');
    assert.match(session.stderr(), /not the CRM/);
    assert.equal(session.stderr().includes(KEY), false);
  });

  it('when the client closes stdin: closes the agent run as DONE and exits 0, stdout still only protocol', async () => {
    const fake = fakeCrm(sampleTables());
    const crm = await startCrm(fake);
    const session = startServer({ KNITTING_AGENT_API_KEY: KEY, KNITTING_CRM_URL: crm.url });

    try {
      await session.call(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'stdio-test', version: '0' } });
      session.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
      await session.call(2, 'tools/call', { name: 'get_budget_status', arguments: {} });
      session.child.stdin!.end();

      const { code } = await session.exited;

      assert.equal(code, 0, session.stderr());
      assert.ok(fake.writes.some((write) => write.name === 'updateAgentRun' && write.data.state === 'DONE'));
      assertOnlyProtocolOnStdout(session);
    } finally {
      session.child.kill('SIGKILL');
      crm.http.close();
    }
  });
});
