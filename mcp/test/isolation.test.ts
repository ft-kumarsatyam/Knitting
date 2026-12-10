import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { AGENT_TOOLS } from '../src/tool-definitions.ts';

const SRC = new URL('../src/', import.meta.url);
const sources = readdirSync(SRC)
  .filter((name) => name.endsWith('.ts'))
  .map((name) => ({ name, text: readFileSync(new URL(name, SRC), 'utf8') }));

describe('what the MCP server cannot do', () => {
  it('holds no Claude key and names no model provider: only the CRM key is read from the environment', () => {
    const envReads = sources.flatMap(({ name, text }) =>
      [...text.matchAll(/process\.env\.([A-Z_]+)/g)].map((match) => `${name}:${match[1]}`),
    );

    assert.deepEqual(envReads, ['main.ts:KNITTING_AGENT_API_KEY']);

    for (const { name, text } of sources.filter((source) => source.name !== 'redact.ts')) {
      assert.doesNotMatch(text, /ANTHROPIC|api\.anthropic|@anthropic-ai|sk-ant/i, name);
    }
  });

  it('imports nothing that can send: no mail, no sender, no network module, one fetch and it goes to the CRM', () => {
    for (const { name, text } of sources) {
      const imports = [...text.matchAll(/from '([^']+)'/g)].map((match) => match[1]!);

      for (const module of imports) {
        assert.doesNotMatch(module, /^(node:)?(http|https|http2|net|tls|dgram|child_process|worker_threads)$|nodemailer|googleapis|gmail|sender|smtp/i, `${name} imports ${module}`);
      }
    }

    const fetches = sources.filter(({ text }) => /\bfetch\(/.test(text)).map(({ name }) => name);

    assert.deepEqual(fetches, ['crm.ts']);
  });

  it('offers no tool that approves, sends or deletes', () => {
    for (const tool of AGENT_TOOLS) {
      assert.doesNotMatch(tool.name, /approve|send|delete|remove|destroy|restore|schedule|publish/i, tool.name);
    }
  });
});
