// AGENT_CONTRACT 3 and 7: the tool list is exactly the ten names, and nothing approves, sends,
// deletes or points at the sender.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { AGENT_TOOLS } from '../src/tool-definitions.ts';
import { makeServer } from './support/fake-crm.ts';

const SECTION_3 = [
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

describe('tool list', () => {
  it('lists exactly the tools of section 3, read tools first', () => {
    const { server } = makeServer();

    assert.deepEqual(
      server.listTools().map((tool) => tool.name),
      SECTION_3,
    );
    assert.deepEqual(
      AGENT_TOOLS.filter((tool) => tool.kind === 'read').map((tool) => tool.name),
      SECTION_3.slice(0, 7),
    );
  });

  it('has no tool that approves, sends, resolves, suppresses, stops, deletes or edits contacts or outcomes', () => {
    const { server } = makeServer();

    for (const { name } of server.listTools()) {
      assert.doesNotMatch(name, /approv|send|sent|resolve|unknown|suppress|kill|switch|delet|remove|destroy|contact_method|person|outcome|stage|verif|gmail|token/i);
    }
  });

  it('takes no address, key, token, URL or endpoint as an argument', () => {
    for (const tool of AGENT_TOOLS) {
      for (const argument of Object.keys(tool.inputSchema.properties)) {
        assert.doesNotMatch(argument, /url|endpoint|host|port|key|token|secret|address|email|sender|gmail|path/i, `${tool.name}.${argument}`);
      }

      assert.equal(tool.inputSchema.additionalProperties, false, `${tool.name} refuses unknown arguments`);
    }
  });

  it('contains no path to the sender or any other service in any name, description or schema', () => {
    const { server } = makeServer();
    const listed = JSON.stringify(server.listTools());

    for (const forbidden of ['3100', '3200', '127.0.0.1', 'localhost', 'http://', 'https://', '/oauth', '/approve', '/send']) {
      assert.equal(listed.includes(forbidden), false, forbidden);
    }
  });

  it('every listed schema is a closed object schema the client can show', () => {
    const { server } = makeServer();

    for (const tool of server.listTools()) {
      assert.equal(tool.inputSchema.type, 'object');
      assert.equal(typeof tool.description, 'string');
      assert.ok(tool.description.length > 20);
    }
  });

  it('says in the description where MCP does less than the app', () => {
    const { server } = makeServer();
    const byName = new Map(server.listTools().map((tool) => [tool.name, tool.description]));

    assert.match(byName.get('create_draft')!, /Over MCP: this sends a proposal, not a draft/);
    assert.match(byName.get('get_proposal')!, /Over MCP: shows only proposals made in this MCP session/);
    assert.match(byName.get('run_fact_check')!, /Over MCP: runs only the word checks/);
    assert.match(byName.get('get_company')!, /hasUsableEmail is always null/);
  });
});
