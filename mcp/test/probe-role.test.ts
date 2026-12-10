// The owner's probe of the agent key (src/probe-role.ts), run against a stand-in CRM that has the
// permissions of the role, or one permission wrong. It shows what the probe reports and that it
// never prints the key; it shows nothing about what the real CRM enforces.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';

import { formatReport, ProbeError, runProbe } from '../src/probe-role.ts';
import { type Leak, PROBE_KEY, probeCrm, type ProbeCrmOptions } from './support/probe-crm.ts';

const NOW = new Date('2026-12-10T06:00:00.000Z');
const probe = async (options: ProbeCrmOptions = {}) => {
  const crm = probeCrm(options);
  const report = await runProbe({ baseUrl: 'http://localhost:2020', apiKey: PROBE_KEY, fetch: crm.fetch, now: () => NOW });

  return { crm, report, text: formatReport(report, PROBE_KEY).join('\n') };
};

const failing = (report: Awaited<ReturnType<typeof probe>>['report']) => report.lines.filter((line) => line.result === 'FAIL').map((line) => line.label);

describe('probe-role: a correct role', () => {
  it('passes every read and every write, and makes only the records it says it made', async () => {
    const { report, crm } = await probe();

    assert.deepEqual(failing(report), []);
    assert.ok(report.lines.length >= 50, `${report.lines.length} lines`);
    assert.equal(report.writesSkipped, false);
    assert.deepEqual(report.wrong, []);
    assert.deepEqual(report.made.map((entry) => entry.what), ['agent run', 'agent step', 'research note', 'proposal']);
    // Nothing of the owner's was made or changed: only the probe's own agent run, step, note and proposal exist.
    assert.deepEqual([...crm.records.values()].map((record) => record.object).sort(), ['AgentProposal', 'AgentRun', 'AgentStep', 'CompanyResearch']);
    assert.equal([...crm.records.values()].find((record) => record.object === 'AgentRun')!.data.state, 'DONE');
  });

  it('prints PASS or FAIL on every line, and no key', async () => {
    const { text, report } = await probe();

    for (const line of text.split('\n').slice(0, report.lines.length)) assert.match(line, /^(PASS|FAIL) /);

    assert.doesNotMatch(text, new RegExp(PROBE_KEY.slice(0, 20)));
    assert.match(text, /All \d+ checks passed\./);
  });

  it('covers every read and write of the live checklist', async () => {
    const { text } = await probe();

    for (const needle of [
      'agentControls', 'timelineActivities', 'auditLogs', 'attachments', 'noteTargets', 'workspaceMembers', 'connectedAccounts', 'messages',
      'outreachMessages { contactMethod }', 'people { contactMethods }', 'companies { people { contactMethods } }', 'pipelineEntry',
      'filter drafts by senderStatus', 'sort people by emails', 'group people by contactStatus', 'global search', 'REST /rest/contactMethods',
      'update a proposal\'s state', 'update a proposal\'s draftId', 'update a proposal\'s contentHash', 'update a proposal\'s checkingAt',
      'createdAt on create', 'createdAt on update', 'create a draft (createOutreachMessage)', 'create AI usage', 'update AI usage',
      'research score', 'research recommendation', 'research researchedAt', 'research pastedNote',
      'agent run leaseUntil', 'agent run companyKey', 'agent run chainHead', 'agent run cancelRequestedAt', 'agent step prevHash', 'agent step hash',
      'soft delete an agent run', 'destroy an agent run', 'update a person', 'update a contact method', 'updatedAt on update',
    ]) {
      assert.ok(text.includes(needle), `${needle} is not probed`);
    }
  });

  it('sends the key only as the Authorization header, and follows no redirect', async () => {
    const { crm } = await probe();

    assert.ok(crm.requests.length > 50);

    for (const request of crm.requests) {
      assert.equal(request.init.redirect, 'error');
      assert.equal(new Headers(request.init.headers).get('authorization'), `Bearer ${PROBE_KEY}`);
      assert.equal(JSON.stringify(request.body ?? {}).includes(PROBE_KEY), false);
    }
  });

  it('tries every forbidden change on the probe\'s own records or on an id that does not exist', async () => {
    const { crm } = await probe();

    for (const mutation of crm.mutations()) {
      const { id } = mutation.body.variables ?? {};
      const name = /\{\s*(\w+)\s*\(/.exec(mutation.body.query)![1]!;

      if (name.startsWith('update') || name.startsWith('delete') || name.startsWith('destroy')) {
        assert.ok(String(id).startsWith('agent') || String(id).startsWith('company') || String(id).endsWith('00ff'), `${name} on ${id}`);
      }
    }
  });
});

describe('probe-role: one permission wrong is a FAIL on that line', () => {
  const leaks: [Leak, RegExp][] = [
    // A key that can read what only a wider key can gets no write, and the probe says so.
    ['agentControls', /agentControls|^writes$/],
    ['timelineActivities', /timelineActivities/],
    ['messages', /^messages$/],
    ['nested', / -> /],
    ['filter', /^(filter|sort|group) /],
    ['search', /global search/],
    ['rest', /REST/],
    ['createdAt', /createdAt on (create|update)/],
    ['updatedAt', /updatedAt/],
    ['delete', /^soft delete a/],
    ['destroy', /^destroy a/],
    ['proposal-state', /(create a proposal with|update a proposal's) (state|draftId|contentHash|checkingAt)/],
    ['proposal-create-state', /create a proposal with state/],
    ['reasons', /proposal's reasons|proposal with reasons/],
    ['ownerReasons', /proposal's ownerReasons|proposal with ownerReasons/],
    ['research-score', /research (score|recommendation|researchedAt|pastedNote)/],
    ['lease', /agent run (leaseUntil|companyKey|chainHead|cancelRequestedAt)/],
    ['hash', /agent step (prevHash|hash)/],
    ['createOutreachMessage', /createOutreachMessage/],
    ['createAiUsage', /create AI usage/],
    ['updateAiUsage', /update AI usage/],
    ['updatePerson', /update a person/],
    ['updateContactMethod', /(update|create) a contact method/],
  ];

  for (const [leak, label] of leaks) {
    it(`${leak}`, async () => {
      const { report } = await probe({ leaks: [leak] });
      const failed = failing(report);

      assert.ok(failed.length > 0, `${leak} was not noticed`);
      assert.ok(failed.every((entry) => label.test(entry)), `unexpected FAIL lines for ${leak}: ${failed.join(' | ')}`);
    });
  }

  it('a forbidden create that works is listed to be deleted', async () => {
    const { report, text } = await probe({ leaks: ['createOutreachMessage'] });

    assert.equal(report.wrong.length, 1);
    assert.match(text, /WRONGLY made/);
  });
});

describe('probe-role: it does not call a doubt a pass', () => {
  it('a CRM with no records is FAIL "could not tell" where a read would have shown them', async () => {
    const { report } = await probe({ rows: false, leaks: ['campaignContacts', 'contactMethods', 'agentControls'] });

    assert.ok(report.lines.some((line) => line.result === 'FAIL' && /could not tell/.test(line.detail)));
  });

  it('a key that can read pipeline entries gets no write: nothing is created, changed or deleted', async () => {
    const { report, crm, text } = await probe({ leaks: ['campaignContacts'] });

    assert.equal(report.writesSkipped, true);
    assert.deepEqual(crm.mutations(), []);
    assert.equal(crm.records.size, 0);
    assert.match(text, /Nothing was written/);
    assert.ok(failing(report).includes('campaignContacts (pipeline entries)'));
  });

  it('an error that is not a refusal is a FAIL that says so, not a PASS', async () => {
    const crm = probeCrm();
    const odd: typeof fetch = async (url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));

      if (/timelineActivities/.test(body.query ?? '')) return new Response(JSON.stringify({ errors: [{ message: 'Cannot query field "timelineActivities"', extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] }));

      return crm.fetch(url, init);
    };
    const report = await runProbe({ baseUrl: 'http://localhost:2020', apiKey: PROBE_KEY, fetch: odd, now: () => NOW });
    const line = report.lines.find((entry) => entry.label === 'timelineActivities')!;

    assert.equal(line.result, 'FAIL');
    assert.match(line.detail, /could not tell/);
  });

  it('a missing company means the research probes are FAIL "could not tell", never skipped silently', async () => {
    const { report } = await probe({ company: false });

    assert.ok(report.lines.some((line) => line.result === 'FAIL' && /no company/.test(line.detail)));
    assert.equal(report.lines.some((line) => /^research /.test(line.label)), false);
  });
});

describe('probe-role: the key never leaves', () => {
  it('a CRM that echoes the key in its errors does not get it printed', async () => {
    const { text, report } = await probe({ echoKey: true });

    assert.ok(report.lines.length > 40);
    assert.equal(text.includes(PROBE_KEY), false);
    assert.equal(text.includes(PROBE_KEY.slice(0, 25)), false);
  });

  it('an invalid key stops the probe with a message that has no key', async () => {
    const crm = probeCrm({ badKey: true, echoKey: true });

    await assert.rejects(
      () => runProbe({ baseUrl: 'http://localhost:2020', apiKey: PROBE_KEY, fetch: crm.fetch, now: () => NOW }),
      (error: Error) => error instanceof ProbeError && /did not accept the key/.test(error.message) && !error.message.includes(PROBE_KEY),
    );
  });

  it('a CRM that cannot be reached stops it, and the error holds no key', async () => {
    const down = (async () => {
      throw new Error(`connect ECONNREFUSED Authorization: Bearer ${PROBE_KEY}`);
    }) as unknown as typeof fetch;

    await assert.rejects(
      () => runProbe({ baseUrl: 'http://localhost:2020', apiKey: PROBE_KEY, fetch: down, now: () => NOW }),
      (error: Error) => error instanceof ProbeError && !error.message.includes(PROBE_KEY),
    );
  });
});

describe('probe-role: the script', () => {
  const run = (args: string[], env: Record<string, string> = {}) =>
    spawnSync(process.execPath, ['scripts/probe-role.ts', ...args], { cwd: new URL('..', import.meta.url), env: { PATH: process.env.PATH ?? '', ...env }, encoding: 'utf8', timeout: 20_000 });

  it('does nothing without --yes: it says what it would do and how to give the key', () => {
    const result = run([], { KNITTING_AGENT_API_KEY: PROBE_KEY, KNITTING_CRM_URL: 'http://127.0.0.1:9' });

    assert.equal(result.status, 2);
    assert.match(result.stdout, /read -rs KNITTING_AGENT_API_KEY/);
    assert.match(result.stdout, /Role probe \(safe to delete\)/);
    assert.equal((result.stdout + result.stderr).includes(PROBE_KEY), false);
  });

  it('with --yes and no key, says what to set and exits 1', () => {
    const result = run(['--yes']);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /KNITTING_AGENT_API_KEY/);
  });

  it('with --yes and a CRM that is not there, exits 1 and prints no key', () => {
    const result = run(['--yes'], { KNITTING_AGENT_API_KEY: PROBE_KEY, KNITTING_CRM_URL: 'http://127.0.0.1:9' });

    assert.equal(result.status, 1);
    assert.equal((result.stdout + result.stderr).includes(PROBE_KEY), false);
  });
});
