// The CRM builds every front component for the browser. One Node-only import anywhere in what it pulls in
// stops the whole app from building, so it cannot be installed.
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../..', import.meta.url));
const folder = `${root}/src/front-components`;

describe('front components', () => {
  it.each(readdirSync(folder).filter((name) => name.endsWith('.tsx')))('%s builds for the browser', async (name) => {
    const result = await build({
      entryPoints: [`${folder}/${name}`],
      absWorkingDir: root,
      bundle: true,
      write: false,
      platform: 'browser',
      format: 'esm',
      jsx: 'automatic',
      logLevel: 'silent',
      alias: { src: `${root}/src` },
      external: ['react', 'react-dom', 'twenty-sdk', 'twenty-client-sdk'],
    }).catch((error) => error);

    expect((result.errors ?? []).map((e: { text: string }) => e.text)).toEqual([]);
  });
});
