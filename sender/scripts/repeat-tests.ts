// `npm run test:repeat [n]`: runs the whole suite n times in a row (default 20, gate G2).
// Stops at the first failing run.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const runs = Number(process.argv[2] ?? 20);

for (let run = 1; run <= runs; run++) {
  const result = spawnSync(process.execPath, [resolve(import.meta.dirname, 'run-vitest.ts'), '--reporter=dot'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
  });
  const summary = (result.stdout.match(/Tests\s+.*$/m) ?? ['no summary'])[0].trim();
  console.log(`run ${run}/${runs}: ${result.status === 0 ? 'pass' : 'FAIL'} · ${summary}`);

  if (result.status !== 0) {
    console.log(result.stdout.slice(-4000));
    console.error(result.stderr.slice(-2000));
    process.exit(1);
  }
}

console.log(`All ${runs} runs passed.`);
