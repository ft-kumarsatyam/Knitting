// AGENT_CONTRACT 5 and 7: every tool call is written to agentRun/agentStep with source MCP,
// including refused and failed calls, and the run ends with a clear note.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { COMPANY_ID, makeServer, NOW, sampleTables, textOf } from './support/fake-crm.ts';

describe('audit trail', () => {
  it('starts one MCP run and records the call as a step', async () => {
    const { server, writes } = makeServer();
    const result = await server.callTool('search_companies', { query: 'Acme' });

    assert.equal(result.isError, undefined);
    assert.deepEqual(
      writes.map((write) => write.name),
      ['createAgentRun', 'createAgentStep', 'updateAgentRun'],
    );

    const [run, step, progress] = writes;

    assert.equal(run!.data.source, 'MCP');
    assert.equal(run!.data.state, 'RUNNING');
    assert.equal(run!.data.maxSteps, 100);
    assert.equal(run!.data.promptVersion, 'tools-v2');
    assert.equal(run!.data.startedAt, NOW.toISOString());
    assert.equal(step!.data.stepNumber, 1);
    assert.equal(step!.data.toolName, 'search_companies');
    assert.equal(step!.data.outcome, 'OK');
    assert.equal(step!.data.costUsd, 0);
    assert.equal(step!.data.argumentsSummary, '{"query":"Acme"}');
    assert.match(step!.data.resultSummary, /^1 companies; \d+ characters$/);
    assert.equal(step!.data.runId, progress!.id);
    assert.deepEqual(progress!.data, { stepCount: 1, costUsd: 0 });
  });

  it('keeps one run for the session and numbers the steps in order', async () => {
    const { server, writes } = makeServer();

    await Promise.all([
      server.callTool('search_companies', {}),
      server.callTool('get_company', { companyId: COMPANY_ID }),
      server.callTool('get_budget_status', {}),
    ]);

    assert.equal(writes.filter((write) => write.name === 'createAgentRun').length, 1);
    assert.deepEqual(
      writes.filter((write) => write.name === 'createAgentStep').map((write) => [write.data.stepNumber, write.data.toolName]),
      [
        [1, 'search_companies'],
        [2, 'get_company'],
        [3, 'get_budget_status'],
      ],
    );
  });

  it('records refused, failed and unknown calls too', async () => {
    const { server, writes } = makeServer();

    await server.callTool('get_company', { companyId: 'no-such-company' });
    await server.callTool('send_email', { to: 'x' });
    await server.callTool('get_company', {});

    const steps = writes.filter((write) => write.name === 'createAgentStep').map((write) => [write.data.toolName, write.data.outcome]);

    assert.deepEqual(steps, [
      ['get_company', 'REFUSED'],
      ['send_email', 'REFUSED'],
      ['get_company', 'REFUSED'],
    ]);
  });

  it('records a CRM failure as an error step', async () => {
    // The CRM answers, but the key may not read companies.
    const { server, writes } = makeServer(sampleTables(), { forbidden: ['campaignContacts', 'contactMethods', 'agentControls', 'companies'] });
    const result = await server.callTool('search_companies', {});

    assert.equal(result.isError, true);
    assert.match(textOf(result), /^Error: The Knitting agent key may not do this/);
    assert.equal(writes.find((write) => write.name === 'createAgentStep')!.data.outcome, 'ERROR');
  });

  it('does not run a tool when the run cannot be recorded', async () => {
    const { server, requests } = makeServer(sampleTables(), { failWrites: ['createAgentRun'] });
    const result = await server.callTool('search_companies', {});

    assert.equal(result.isError, true);
    assert.match(textOf(result), /could not be recorded in Knitting, so it was not carried out/);
    assert.equal(requests.some((request) => request.query.includes('companies(')), false);
  });

  it('says so when a step could not be written after the tool ran', async () => {
    const { server, logs } = makeServer(sampleTables(), { failWrites: ['createAgentStep'] });
    const result = await server.callTool('search_companies', {});

    assert.match(textOf(result), /could not be written to the agent log/);
    assert.ok(logs.some((line) => line.includes('could not record a step')));
  });

  it('stops at the step cap with a clear note, and does nothing after it', async () => {
    const { server, writes, requests } = makeServer(sampleTables(), {}, { maxSteps: 2 });

    await server.callTool('get_budget_status', {});
    await server.callTool('get_budget_status', {});

    const finish = writes.find((write) => write.name === 'updateAgentRun' && write.data.state);

    assert.equal(finish!.data.state, 'STOPPED');
    assert.match(finish!.data.note, /step cap of 2/);

    const before = requests.length;
    const third = await server.callTool('search_companies', {});

    assert.equal(third.isError, true);
    assert.match(textOf(third), /^Stopped: this MCP session reached its step cap of 2/);
    assert.equal(requests.length, before);
  });

  it('finishes the run as done when the session closes', async () => {
    const { server, writes } = makeServer();

    await server.callTool('get_budget_status', {});
    await server.close();

    const finish = writes.at(-1)!;

    assert.equal(finish.name, 'updateAgentRun');
    assert.equal(finish.data.state, 'DONE');
    assert.equal(finish.data.stepCount, 1);
    assert.equal(finish.data.finishedAt, NOW.toISOString());
  });

  it('writes nothing at all when the session closes before any call', async () => {
    const { server, writes } = makeServer();

    await server.close();
    assert.deepEqual(writes, []);
  });
});
