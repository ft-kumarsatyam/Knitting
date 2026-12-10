// AGENT_CONTRACT 5 and 7: the key comes only from the environment and never appears in output,
// errors, logs or the audit trail.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ConfigError, readConfig } from '../src/config.ts';
import { redactSecrets } from '../src/redact.ts';
import { COMPANY_ID, KEY, makeServer, sampleTables, textOf } from './support/fake-crm.ts';

const everything = (parts: { server?: unknown; logs: string[]; writes: unknown[]; results: unknown[] }) =>
  JSON.stringify([parts.logs, parts.writes, parts.results]);

describe('the key', () => {
  it('is sent only as the bearer token', async () => {
    const { server, requests } = makeServer();

    await server.callTool('search_companies', {});

    assert.ok(requests.length > 0);

    for (const request of requests) {
      assert.equal(request.authorization, `Bearer ${KEY}`);
      assert.equal(JSON.stringify([request.query, request.variables]).includes(KEY), false);
    }
  });

  it('is redacted when the CRM echoes it in an error', async () => {
    const { server, logs, writes } = makeServer(sampleTables(), { errorMessage: `bad token ${KEY} for Bearer ${KEY}` });
    const result = await server.callTool('search_companies', {});

    assert.equal(result.isError, true);
    assert.equal(everything({ logs, writes, results: [result] }).includes(KEY), false);
    assert.equal(textOf(result).includes('eyJ'), false);
  });

  it('is redacted when it shows up in CRM data, in arguments, or in the audit summaries', async () => {
    const tables = sampleTables();

    tables.companies![0]!.name = `Acme ${KEY}`;
    tables.companies![0]!.hiringSignals = `token sk-ant-api03-abcdefghijklmnop and ${KEY}`;

    const { server, logs, writes } = makeServer(tables);
    const results = [
      // Refused (too long), but its arguments are still summarised in the audit step.
      await server.callTool('search_companies', { query: KEY }),
      await server.callTool('search_companies', { query: 'Acme' }),
      await server.callTool('get_company', { companyId: COMPANY_ID }),
    ];

    assert.equal(writes.filter((write) => write.name === 'createAgentStep').length, 3);
    const all = everything({ logs, writes, results });

    assert.equal(all.includes(KEY), false);
    assert.equal(all.includes('sk-ant-api03'), false);
    assert.ok(all.includes('[key]'));
  });

  it('is never in a settings error', () => {
    try {
      readConfig({ KNITTING_AGENT_API_KEY: `${KEY} extra`, KNITTING_CRM_URL: 'http://localhost:2020' });
      assert.fail('should refuse');
    } catch (error) {
      assert.ok(error instanceof ConfigError);
      assert.equal(error.message.includes(KEY), false);
    }

    try {
      readConfig({ KNITTING_AGENT_API_KEY: KEY, KNITTING_CRM_URL: 'http://127.0.0.1:3100' });
      assert.fail('should refuse');
    } catch (error) {
      assert.ok(error instanceof ConfigError);
      assert.equal((error as Error).message.includes(KEY), false);
    }
  });

  it('cannot be passed as a tool argument', async () => {
    const { server, writes } = makeServer();
    const result = await server.callTool('get_budget_status', { apiKey: KEY });

    assert.equal(result.isError, true);
    assert.equal(JSON.stringify([result, writes]).includes(KEY), false);
  });
});

describe('redactSecrets', () => {
  it('removes the exact key, token shapes and bearer values', () => {
    assert.equal(redactSecrets(`a ${KEY} b`, [KEY]), 'a [key] b');
    assert.equal(redactSecrets('x eyJabcd.eyJefgh.ijklmnop y'), 'x [key] y');
    assert.equal(redactSecrets('sk-ant-api03-XYZ_123'), '[key]');
    assert.equal(redactSecrets('Authorization: Bearer abc.def'), 'Authorization: Bearer [key]');
    assert.equal(redactSecrets('ordinary text', ['short']), 'ordinary text');
  });
});
