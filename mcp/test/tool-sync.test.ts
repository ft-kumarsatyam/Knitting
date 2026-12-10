// AGENT_PLAN B2: src/tool-definitions.ts is generated from the app's single schema source by
// `npm run sync:tools`, never edited by hand, and `npm run check:tools` fails when it drifts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, describe, it } from 'node:test';

import { APP_TOOL_FILE, checkToolCopy, generateToolCopy, GENERATED_HEADER, MCP_TOOL_FILE } from '../scripts/tool-sync.ts';

const SCRIPT = fileURLToPath(new URL('../scripts/sync-tools.ts', import.meta.url));
// TMPDIR may point at a drive that is not mounted (docs/AGENT_RUN_PLAN.md, machine notes).
const scratchBase = [tmpdir(), '/tmp'].find((dir) => existsSync(dir)) ?? fileURLToPath(new URL('.', import.meta.url));
const scratch = mkdtempSync(join(scratchBase, 'knitting-mcp-sync-'));

after(() => rmSync(scratch, { recursive: true, force: true }));

const run = (...args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });

describe('generated tool definitions', () => {
  it('the copy in src is the app file under a "generated, do not edit" header', () => {
    const app = readFileSync(APP_TOOL_FILE, 'utf8');
    const copy = readFileSync(MCP_TOOL_FILE, 'utf8');

    assert.match(GENERATED_HEADER, /GENERATED, DO NOT EDIT/);
    assert.match(GENERATED_HEADER, /npm run sync:tools/);
    assert.ok(copy.startsWith(GENERATED_HEADER));
    assert.equal(copy.slice(GENERATED_HEADER.length), app);
    assert.equal(copy, generateToolCopy(app));
  });

  it('every header line is a comment, so the copy stays a plain module', () => {
    for (const line of GENERATED_HEADER.split('\n').filter(Boolean)) assert.match(line, /^\/\/ /);
  });

  it('checkToolCopy accepts the exact copy and says what is wrong with anything else', () => {
    const app = 'export const A = 1;\n';

    assert.deepEqual(checkToolCopy(app, generateToolCopy(app)), { ok: true });
    const missing = checkToolCopy(app, undefined);

    assert.equal(missing.ok, false);
    assert.match(missing.ok ? '' : missing.reason, /missing/);
    assert.equal(checkToolCopy(app, app).ok, false, 'no header');
    assert.equal(checkToolCopy(app, generateToolCopy(app).replace('1', '2')).ok, false, 'edited by hand');
    assert.equal(checkToolCopy(app, generateToolCopy('export const A = 2;\n')).ok, false, 'app changed');
    assert.equal(checkToolCopy(app, generateToolCopy(app).replace(/\n/g, '\r\n')).ok, false, 'line endings changed');
  });

  it('`check:tools` passes on the committed copy', () => {
    const result = run('--check');

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /up to date/);
  });

  it('`check:tools` fails, and names the fix, when the copy differs from the app file', () => {
    const app = join(scratch, 'app.ts');
    const out = join(scratch, 'out.ts');

    writeFileSync(app, 'export const A = 1;\n');
    writeFileSync(out, generateToolCopy('export const A = 2;\n'));

    const result = run('--check', '--app', app, '--out', out);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /npm run sync:tools/);
    assert.equal(readFileSync(out, 'utf8'), generateToolCopy('export const A = 2;\n'), 'the check writes nothing');
  });

  it('`check:tools` fails when the copy is missing', () => {
    const app = join(scratch, 'app2.ts');

    writeFileSync(app, 'export const A = 1;\n');

    const result = run('--check', '--app', app, '--out', join(scratch, 'nothing-here.ts'));

    assert.equal(result.status, 1);
    assert.match(result.stderr, /missing/);
  });

  it('`sync:tools` writes the copy, and then the check passes', () => {
    const app = join(scratch, 'app3.ts');
    const out = join(scratch, 'out3.ts');

    writeFileSync(app, 'export const B = 3;\n');
    writeFileSync(out, 'stale\n');

    const synced = run('--app', app, '--out', out);

    assert.equal(synced.status, 0, synced.stderr);
    assert.equal(readFileSync(out, 'utf8'), generateToolCopy('export const B = 3;\n'));
    assert.equal(run('--check', '--app', app, '--out', out).status, 0);
  });

  it('refuses an unknown option rather than guessing', () => {
    const result = run('--chek');

    assert.equal(result.status, 2);
    assert.match(result.stderr, /--chek/);
  });
});
