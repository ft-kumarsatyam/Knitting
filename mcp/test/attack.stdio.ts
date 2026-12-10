// Step B4 (tester): attacks on the stdio transport. It starts `node src/main.ts` as a child process, as
// Claude Desktop would, with a stand-in CRM on 127.0.0.1 that a test can hold back. Each case must leave
// stdout holding only JSON-RPC messages and the session's agent run closed. Run: `npm run test:stdio`.
//
// The stand-in CRM proves nothing about what the real CRM enforces (see support/fake-crm.ts).
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { createServer, type Server as HttpServer } from 'node:http';
import { type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

import { COMPANY_ID, fakeCrm, KEY, PERSON_ID, sampleTables, SKILL_ID } from './support/fake-crm.ts';

const MAIN = fileURLToPath(new URL('../src/main.ts', import.meta.url));
const INIT = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'attack-test', version: '0' } };

type Hold = (body: { query: string; variables: any }) => Promise<void> | undefined;

// The CRM stand-in over HTTP. `hold` may return a promise: the answer waits for it.
const startCrm = async (fake: ReturnType<typeof fakeCrm>, hold: Hold = () => undefined, rewrite?: (body: string, text: string) => string) => {
  const arrivals: string[] = [];
  const http = createServer(async (request, response) => {
    const chunks: Buffer[] = [];

    for await (const chunk of request) chunks.push(chunk as Buffer);

    const body = Buffer.concat(chunks).toString('utf8');
    const parsed = JSON.parse(body);

    arrivals.push(/^\s*mutation/.test(parsed.query) ? /\{\s*(\w+)/.exec(parsed.query)?.[1] ?? 'mutation' : 'query');
    await hold(parsed);

    const answer = await fake.fetch('http://fake/graphql', { method: 'POST', headers: { authorization: String(request.headers.authorization ?? '') }, body });
    const text = await answer.text();

    response.writeHead(answer.status, { 'content-type': 'application/json' });
    response.end(rewrite ? rewrite(body, text) : text);
  });

  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));

  return { http, arrivals, url: `http://127.0.0.1:${(http.address() as AddressInfo).port}` };
};

type Session = {
  child: ChildProcess;
  stdout: () => string;
  stderr: () => string;
  lines: () => unknown[];
  send: (message: object | string | Buffer) => void;
  call: (id: number | string, method: string, params?: object) => Promise<any>;
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
};

const startServer = (env: Record<string, string>): Session => {
  const child = spawn(process.execPath, [MAIN], { env: { PATH: process.env.PATH ?? '', ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  const lines: unknown[] = [];
  const watchers: { match: (message: any) => boolean; resolve: (message: any) => void }[] = [];
  let stdout = '';
  let stderr = '';
  let pending = '';

  // A stdin that the child has closed must not crash the test.
  child.stdin!.on('error', () => undefined);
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
  const waitFor = (match: (message: any) => boolean, label: string, ms = 15_000) =>
    new Promise<any>((resolve, reject) => {
      const found = lines.find((line) => typeof line === 'object' && match(line));

      if (found) return resolve(found);

      const timer = setTimeout(() => reject(new Error(`no ${label}; stderr: ${stderr.slice(-500)}`)), ms);

      watchers.push({ match, resolve: (message) => (clearTimeout(timer), resolve(message)) });
    });
  const send = (message: object | string | Buffer) =>
    child.stdin!.write(Buffer.isBuffer(message) ? message : `${typeof message === 'string' ? message : JSON.stringify(message)}\n`);

  return {
    child,
    stdout: () => stdout,
    stderr: () => stderr,
    lines: () => lines,
    send,
    call: (id, method, params = {}) => {
      const answer = waitFor((message: any) => message.id === id && !('method' in message), `answer to ${method} #${id}`);

      send({ jsonrpc: '2.0', id, method, params });

      return answer;
    },
    exited,
  };
};

const handshake = async (session: Session) => {
  await session.call(1, 'initialize', INIT);
  session.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
};

const assertOnlyProtocolOnStdout = (session: Session) => {
  assert.ok(session.stdout() === '' || session.stdout().endsWith('\n'), 'stdout ends at a message boundary');

  for (const line of session.lines()) {
    assert.equal(typeof line, 'object', `not a protocol message on stdout: ${String(line).slice(0, 200)}`);
    assert.equal((line as any).jsonrpc, '2.0');
  }

  assert.equal(session.stdout().includes('[knitting-mcp]'), false, 'no log line on stdout');
  assert.equal(session.stdout().includes(KEY), false, 'no key on stdout');
  assert.equal(session.stderr().includes(KEY), false, 'no key on stderr');
};

const finishes = (fake: ReturnType<typeof fakeCrm>) => fake.writes.filter((write) => write.name === 'updateAgentRun' && write.data.state);
const callOf = (id: number, name: string, args: object = {}) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Runs one case with a fresh CRM and child, and always cleans up.
const withSession = async (
  body: (context: { session: Session; fake: ReturnType<typeof fakeCrm>; crm: Awaited<ReturnType<typeof startCrm>> }) => Promise<void>,
  options: { hold?: Hold; rewrite?: (body: string, text: string) => string; env?: Record<string, string> } = {},
) => {
  const fake = fakeCrm(sampleTables());
  const crm = await startCrm(fake, options.hold, options.rewrite);
  const session = startServer({ KNITTING_AGENT_API_KEY: KEY, KNITTING_CRM_URL: crm.url, ...options.env });

  try {
    await body({ session, fake, crm });
  } finally {
    session.child.kill('SIGKILL');
    crm.http.closeAllConnections?.();
    crm.http.close();
  }
};

describe('attack over stdio: bad input', () => {
  it('a flood of malformed lines is survived: stdout stays protocol only, the next call is answered, and the run is closed as DONE', async () => {
    await withSession(async ({ session, fake }) => {
      await handshake(session);

      const garbage = [
        'not json', '{', '}', '[', '[]', 'null', '123', '"text"', 'true', '{"jsonrpc":"2.0"}', '{"jsonrpc":"2.0","id":1}',
        '{"jsonrpc":"2.0","method":"tools/call"}', '{"jsonrpc":"2.0","id":"x","method":"tools/call","params":null}', '{"jsonrpc":"1.0","id":3,"method":"tools/list"}',
        '\u0000\u0001\u0002', '\uFEFF{"jsonrpc":"2.0","id":9,"method":"tools/list"}', '{"jsonrpc":"2.0","id":9,"method":"__proto__"}',
        '{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{"arguments":{"__proto__":{"x":1}}}}', '   ', '\r', 'x'.repeat(100_000),
      ];
      const batch: string[] = [];

      for (let at = 0; at < 3000; at++) batch.push(garbage[at % garbage.length]!);

      session.send(`${batch.join('\n')}\n`);
      session.send(Buffer.from([0xff, 0xfe, 0x00, 0x80, 0x0a]));

      const list = await session.call(2, 'tools/list');

      assert.equal(list.result.tools.length, 10);

      const call = await session.call(3, 'tools/call', { name: 'get_budget_status', arguments: {} });

      assert.equal(call.result.isError, undefined);
      assert.equal(session.child.exitCode, null, 'still running');

      session.child.stdin!.end();
      assert.equal((await session.exited).code, 0, session.stderr());
      assert.equal(finishes(fake).length, 1);
      assert.equal(finishes(fake)[0]!.data.state, 'DONE');
      assertOnlyProtocolOnStdout(session);
    });
  });

  it('a line over 1 MB is survived, whether it is a valid call, garbage, or valid JSON that is not a request', async () => {
    await withSession(async ({ session, fake }) => {
      await handshake(session);

      const big = 'a'.repeat(1_500_000);

      // 1. A valid tools/call whose argument is 1.5 MB: refused by length, recorded in under 400 characters.
      const long = await session.call(10, 'tools/call', { name: 'search_companies', arguments: { query: big } });

      assert.equal(long.result.isError, true);
      assert.match(long.result.content[0].text, /too long/);
      assert.ok(long.result.content[0].text.length < 500);

      // 2. Garbage with no structure, 3 MB on one line.
      session.send(`${'{"x":'.repeat(600_000)}\n`);
      // 3. Valid JSON that is not a request, 1.5 MB.
      session.send(JSON.stringify([big]));

      // 4. A valid call with a huge tool name.
      const named = await session.call(11, 'tools/call', { name: big, arguments: {} });

      assert.equal(named.result.isError, true);
      assert.ok(named.result.content[0].text.length < 800);

      const after = await session.call(12, 'tools/call', { name: 'get_company', arguments: { companyId: COMPANY_ID } });

      assert.equal(after.result.isError, undefined);
      assert.equal(session.child.exitCode, null);

      for (const step of fake.writes.filter((write) => write.name === 'createAgentStep')) {
        assert.ok(step.data.argumentsSummary.length <= 400);
        assert.ok(step.data.toolName.length <= 80);
      }

      session.child.stdin!.end();
      assert.equal((await session.exited).code, 0, session.stderr());
      assert.equal(finishes(fake)[0]!.data.state, 'DONE');
      assertOnlyProtocolOnStdout(session);
    });
  });

  it('two requests in one write are both answered, run one at a time, and recorded as steps 1 and 2', async () => {
    let inFlight = 0;
    let overlap = 0;

    await withSession(
      async ({ session, fake }) => {
        await handshake(session);

        // Both lines in a single chunk.
        session.child.stdin!.write(
          `${JSON.stringify(callOf(21, 'create_draft', { personId: PERSON_ID, subject: 'Backend role at Acme', body: 'Hello Asha. I have used TypeScript for 4 years.', factIds: [`skill:${SKILL_ID}`] }))}\n` +
            `${JSON.stringify(callOf(22, 'create_draft', { personId: PERSON_ID, subject: 'Backend role at Acme', body: 'Hello Asha. I have used TypeScript for 4 years.', factIds: [`skill:${SKILL_ID}`] }))}\n`,
        );

        const answers = await Promise.all([
          new Promise<any>((resolve) => {
            const timer = setInterval(() => {
              const found = session.lines().find((line: any) => line?.id === 21);

              if (found) (clearInterval(timer), resolve(found));
            }, 20);
          }),
          new Promise<any>((resolve) => {
            const timer = setInterval(() => {
              const found = session.lines().find((line: any) => line?.id === 22);

              if (found) (clearInterval(timer), resolve(found));
            }, 20);
          }),
        ]);

        for (const answer of answers) assert.equal(answer.result.isError, undefined, JSON.stringify(answer));

        const steps = fake.writes.filter((write) => write.name === 'createAgentStep');

        assert.deepEqual(steps.map((step) => step.data.stepNumber), [1, 2]);
        assert.equal(fake.writes.filter((write) => write.name === 'createAgentRun').length, 1, 'one run for the session');
        assert.equal(fake.writes.filter((write) => write.name === 'createAgentProposal').length, 2);
        assert.equal(overlap, 0, 'the second call read nothing while the first was still being recorded');
        assertOnlyProtocolOnStdout(session);
      },
      {
        // A slow CRM, so a server that did not queue would overlap its calls.
        hold: async (body) => {
          if (!/mutation/.test(body.query)) {
            inFlight += 1;
            overlap += inFlight > 1 ? 1 : 0;
            await sleep(40);
            inFlight -= 1;
          }
        },
      },
    );
  });
});

describe('attack over stdio: the session ends while a call is running', () => {
  // The CRM holds the company read until the test lets it go.
  const gate = () => {
    let release!: () => void;
    let reached!: () => void;
    const open = new Promise<void>((resolve) => (release = resolve));
    const arrived = new Promise<void>((resolve) => (reached = resolve));

    return { open, arrived, release, reached };
  };

  it('stdin closed during a CRM call: the call finishes, the run is closed as DONE with the step counted, exit 0', async () => {
    const hold = gate();

    await withSession(
      async ({ session, fake }) => {
        await handshake(session);
        session.send(callOf(30, 'search_companies', { query: 'Acme' }));
        await hold.arrived;
        session.child.stdin!.end();
        await sleep(150);
        assert.equal(session.child.exitCode, null, 'waits for the call in progress');
        hold.release();

        const { code } = await session.exited;

        assert.equal(code, 0, session.stderr());
        assert.equal(finishes(fake).length, 1);
        assert.equal(finishes(fake)[0]!.data.state, 'DONE');
        assert.equal(finishes(fake)[0]!.data.stepCount, 1);
        // The client closed its end, so the answer to the call in progress may be dropped; the run record is what matters.
        assertOnlyProtocolOnStdout(session);
      },
      { hold: (body) => (/companies\(/.test(body.query) ? (hold.reached(), hold.open) : undefined) },
    );
  });

  it('SIGTERM during a CRM call: the call finishes, the run is closed as DONE, exit 0, stdout clean', async () => {
    const hold = gate();

    await withSession(
      async ({ session, fake }) => {
        await handshake(session);
        session.send(callOf(31, 'search_companies', { query: 'Acme' }));
        await hold.arrived;
        session.child.kill('SIGTERM');
        await sleep(150);
        hold.release();

        const { code, signal } = await session.exited;

        assert.equal(signal, null);
        assert.equal(code, 0, session.stderr());
        assert.equal(finishes(fake).length, 1);
        assert.equal(finishes(fake)[0]!.data.state, 'DONE');
        assertOnlyProtocolOnStdout(session);
      },
      { hold: (body) => (/companies\(/.test(body.query) ? (hold.reached(), hold.open) : undefined) },
    );
  });

  it('SIGTERM and SIGINT together, twice, still close the run once', async () => {
    await withSession(async ({ session, fake }) => {
      await handshake(session);
      await session.call(2, 'tools/call', { name: 'get_budget_status', arguments: {} });
      session.child.kill('SIGTERM');
      session.child.kill('SIGINT');
      session.child.kill('SIGTERM');

      const { code } = await session.exited;

      assert.equal(code, 0, session.stderr());
      assert.equal(finishes(fake).length, 1);
      assertOnlyProtocolOnStdout(session);
    });
  });

  it('SIGTERM while the CRM never answers: the process still ends, in bounded time, with stdout clean', async () => {
    const hold = gate();

    await withSession(
      async ({ session, fake }) => {
        await handshake(session);
        session.send(callOf(32, 'search_companies', { query: 'Acme' }));
        await hold.arrived;

        const started = Date.now();

        session.child.kill('SIGTERM');

        const { code } = await Promise.race([session.exited, sleep(30_000).then(() => ({ code: 'still running' as any }))]);
        const waited = Date.now() - started;

        // Let the held request go so the stand-in can stop.
        hold.release();
        assert.notEqual(code, 'still running', `the process did not end within 30 s of SIGTERM (stderr: ${session.stderr().slice(-300)})`);
        assert.ok(waited < 15_000, `SIGTERM took ${waited} ms while the CRM did not answer`);
        assert.equal(code, 0, session.stderr());
        assert.equal(finishes(fake).length, 1, 'the run is closed');
        assertOnlyProtocolOnStdout(session);
      },
      { hold: (body) => (/companies\(/.test(body.query) ? (hold.reached(), hold.open) : undefined) },
    );
  });

  it('stdin closed before any call: exit 0 and nothing is written to the CRM', async () => {
    await withSession(async ({ session, fake }) => {
      await handshake(session);
      session.child.stdin!.end();
      assert.equal((await session.exited).code, 0);
      assert.deepEqual(fake.writes, []);
      assertOnlyProtocolOnStdout(session);
    });
  });
});

describe('attack over stdio: the key never leaves the process', () => {
  it('a CRM that echoes the key (plain, split, as a bearer value) in every error leaves it out of stdout and stderr', async () => {
    await withSession(
      async ({ session, fake }) => {
        await handshake(session);

        const answers = [
          await session.call(40, 'tools/call', { name: 'search_companies', arguments: {} }),
          await session.call(41, 'tools/call', { name: 'get_company', arguments: { companyId: COMPANY_ID } }),
          await session.call(42, 'tools/call', { name: KEY, arguments: { [KEY]: KEY } }),
          await session.call(43, 'tools/call', { name: 'create_draft', arguments: { personId: PERSON_ID, subject: KEY.slice(0, 40), body: `Hello. ${KEY}`, factIds: [`skill:${SKILL_ID}`] } }),
        ];

        for (const answer of answers) assert.equal(JSON.stringify(answer).includes(KEY), false);

        session.child.stdin!.end();
        await session.exited;
        assert.equal(JSON.stringify(fake.writes).includes(KEY), false);
        assertOnlyProtocolOnStdout(session);
      },
      {
        rewrite: (_body, text) => {
          // After the key check, every answer is an error that echoes the key three ways.
          const parsed = JSON.parse(text);

          if (parsed.data?.campaignContacts) return text;
          if (parsed.data && !('createAgentRun' in parsed.data) && !('createAgentStep' in parsed.data) && !('updateAgentRun' in parsed.data) && !('createAgentProposal' in parsed.data)) {
            return JSON.stringify({ errors: [{ message: `denied for ${KEY} and authorization: Bearer ${KEY} and ${KEY.replace(/(.{7})/g, '$1\u200B')}`, extensions: { code: 'INTERNAL' } }] });
          }

          return text;
        },
      },
    );
  });

  it('a CRM that answers with HTML, a huge body or nothing leaves stdout clean and the session usable', async () => {
    let mode = 'html';

    await withSession(
      async ({ session, fake }) => {
        await handshake(session);

        for (const next of ['html', 'huge', 'empty', 'ok']) {
          mode = next;

          const answer = await session.call(50 + ['html', 'huge', 'empty', 'ok'].indexOf(next), 'tools/call', { name: 'search_companies', arguments: {} });

          assert.equal(typeof answer.result.content[0].text, 'string');
          assert.ok(answer.result.content[0].text.length < 14_000);
        }

        session.child.stdin!.end();
        assert.equal((await session.exited).code, 0, session.stderr());
        assert.ok(finishes(fake).length <= 1);
        assertOnlyProtocolOnStdout(session);
      },
      {
        rewrite: (body, text) => {
          if (/KeyCheck/.test(body) || /mutation/.test(body)) return text;

          return mode === 'html' ? '<html><body>502 Bad Gateway</body></html>' : mode === 'huge' ? JSON.stringify({ data: { companies: { edges: [], pageInfo: { hasNextPage: false } }, pad: 'x'.repeat(5_000_000) } }) : mode === 'empty' ? '' : text;
        },
      },
    );
  });
});
