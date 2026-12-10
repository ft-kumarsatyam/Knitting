// Settings: the key only from the environment, the CRM only, never the sender.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { checkCrmUrl, ConfigError, readConfig } from '../src/config.ts';
import { KEY } from './support/fake-crm.ts';

describe('settings', () => {
  it('needs the agent key', () => {
    assert.throws(() => readConfig({}), ConfigError);
    assert.throws(() => readConfig({ KNITTING_AGENT_API_KEY: '   ' }), /KNITTING_AGENT_API_KEY/);
  });

  it('defaults to the local CRM and the default limits', () => {
    const config = readConfig({ KNITTING_AGENT_API_KEY: KEY });

    assert.equal(config.crmUrl, 'http://localhost:2020');
    assert.equal(config.maxSteps, 100);
    assert.equal(config.hardStopUsd, 90);
    assert.equal(config.budgetProblem, undefined);
  });

  it('never points at the sender or the providers service', () => {
    for (const url of ['http://127.0.0.1:3100', 'http://localhost:3100', 'http://127.0.0.1:3200', 'https://crm.example:3100']) {
      assert.throws(() => checkCrmUrl(url), /not the CRM/, url);
    }
  });

  it('needs https away from this machine, and just the address', () => {
    assert.throws(() => checkCrmUrl('http://crm.example'), /https/);
    assert.throws(() => checkCrmUrl('http://localhost:2020/graphql'), /just the CRM address/);
    assert.throws(() => checkCrmUrl('http://user:pw@localhost:2020'), /just the CRM address/);
    assert.throws(() => checkCrmUrl('not a url'), ConfigError);
    assert.equal(checkCrmUrl('https://crm.example/'), 'https://crm.example');
  });

  it('keeps the step cap within bounds', () => {
    assert.throws(() => readConfig({ KNITTING_AGENT_API_KEY: KEY, KNITTING_MCP_MAX_STEPS: '501' }), /1 to 500/);
    assert.throws(() => readConfig({ KNITTING_AGENT_API_KEY: KEY, KNITTING_MCP_MAX_STEPS: '0' }), /1 to 500/);
    assert.equal(readConfig({ KNITTING_AGENT_API_KEY: KEY, KNITTING_MCP_MAX_STEPS: '20' }).maxSteps, 20);
  });

  it('treats an unreadable budget limit as a problem that stops writing', () => {
    const config = readConfig({ KNITTING_AGENT_API_KEY: KEY, KNITTING_AI_HARD_STOP_USD: 'lots' });

    assert.match(config.budgetProblem!, /KNITTING_AI_HARD_STOP_USD/);
  });
});
