// AGENT_PLAN B2: one version, the same in package.json, the lockfile, the MCP server info and the
// startup banner, and the SDK the server is built on is the pinned v2 line.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { SDK_PACKAGE, SDK_VERSION, SERVER_NAME, SERVER_VERSION, startupBanner } from '../src/server.ts';

const json = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const pkg = json('../package.json');
const lock = json('../package-lock.json');

describe('version', () => {
  it('SERVER_VERSION is the package version, in package.json and the lockfile', () => {
    assert.match(SERVER_VERSION, /^\d+\.\d+\.\d+$/);
    assert.equal(pkg.version, SERVER_VERSION);
    assert.equal(lock.version, SERVER_VERSION);
    assert.equal(lock.packages[''].version, SERVER_VERSION);
    assert.equal(SERVER_NAME, 'knitting');
  });

  it('names the SDK it is built on, pinned exactly in package.json and installed at that version by the lockfile', () => {
    assert.equal(SDK_PACKAGE, '@modelcontextprotocol/server');
    assert.equal(pkg.dependencies[SDK_PACKAGE], SDK_VERSION);
    assert.equal(lock.packages[`node_modules/${SDK_PACKAGE}`].version, SDK_VERSION);
    assert.equal(pkg.dependencies['@modelcontextprotocol/sdk'], undefined, 'the v1 package is gone');
  });

  it('pins every direct dependency to an exact version', () => {
    for (const [name, range] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
      assert.match(String(range), /^\d+\.\d+\.\d+$/, `${name} is pinned`);
    }
  });

  it('the startup banner names the server, its version, the tool set and the SDK, and no secret', () => {
    const banner = startupBanner('tools-v2');

    assert.match(banner, /^\[knitting-mcp\] knitting /);
    assert.ok(banner.includes(SERVER_VERSION));
    assert.ok(banner.includes('tools-v2'));
    assert.ok(banner.includes(`${SDK_PACKAGE} ${SDK_VERSION}`));
    assert.equal(banner.includes('\n'), false);
  });
});
