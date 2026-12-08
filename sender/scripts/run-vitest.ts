// Runs vitest with a writable TMPDIR. On this machine TMPDIR can point at an
// unmounted drive (docs/AGENT_RUN_PLAN.md, machine notes).
// Usage: node scripts/run-vitest.ts [vitest args]
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const env = { ...process.env };

try {
  rmSync(mkdtempSync(join(env.TMPDIR ?? '/tmp', 'probe-')), { recursive: true });
} catch {
  env.TMPDIR = '/tmp';
}

const result = spawnSync('npx', ['vitest', 'run', ...process.argv.slice(2)], { stdio: 'inherit', env });

process.exit(result.status ?? 1);
