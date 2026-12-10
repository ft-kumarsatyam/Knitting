// AGENT_CONTRACT 5 and 7 (cross-part): the MCP server's tool schemas are an exact copy of Part A's
// single schema source. This fails as soon as either side changes without the other.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import * as appTools from '../../app/src/ai/agent/tool-definitions.ts';
import { GENERATED_HEADER } from '../scripts/tool-sync.ts';
import * as mcpTools from '../src/tool-definitions.ts';

const APP_FILE = new URL('../../app/src/ai/agent/tool-definitions.ts', import.meta.url);
const MCP_FILE = new URL('../src/tool-definitions.ts', import.meta.url);

const fingerprint = (tools: readonly { name: string; kind: string; description: string; inputSchema: unknown }[]) =>
  createHash('sha256')
    .update(JSON.stringify(tools.map(({ name, kind, description, inputSchema }) => ({ name, kind, description, inputSchema }))))
    .digest('hex');

describe('the same tools in the app (Part A) and the MCP server (Part B)', () => {
  it('has the same tool names in the same order', () => {
    assert.deepEqual(mcpTools.AGENT_TOOL_NAMES, appTools.AGENT_TOOL_NAMES);
  });

  it('has the same tool set version', () => {
    assert.equal(mcpTools.TOOL_SET_VERSION, appTools.TOOL_SET_VERSION);
    assert.equal(mcpTools.TOOL_SET_VERSION, 'tools-v2');
  });

  it('has the same kinds, descriptions and argument schemas', () => {
    assert.equal(fingerprint(mcpTools.AGENT_TOOLS), fingerprint(appTools.AGENT_TOOLS));
    assert.deepEqual(JSON.parse(JSON.stringify(mcpTools.AGENT_TOOLS)), JSON.parse(JSON.stringify(appTools.AGENT_TOOLS)));
  });

  it('is a byte-for-byte copy of the app file under the generated header, so the validator and the untrusted wrapper match too', () => {
    assert.equal(readFileSync(MCP_FILE, 'utf8'), GENERATED_HEADER + readFileSync(APP_FILE, 'utf8'));
  });
});
