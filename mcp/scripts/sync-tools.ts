// `npm run sync:tools`  writes src/tool-definitions.ts from app/src/ai/agent/tool-definitions.ts.
// `npm run check:tools` writes nothing and exits 1 if the copy differs (CI runs this).
// --app <file> and --out <file> point it at other files (used by the tests).
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { APP_TOOL_FILE, checkToolCopy, generateToolCopy, MCP_TOOL_FILE } from './tool-sync.ts';

let options: { check?: boolean; app?: string; out?: string };

try {
  ({ values: options } = parseArgs({
    options: { check: { type: 'boolean' }, app: { type: 'string' }, out: { type: 'string' } },
    strict: true,
    allowPositionals: false,
  }));
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\nUse: node scripts/sync-tools.ts [--check]\n`);
  process.exit(2);
}

const appFile = options.app ?? APP_TOOL_FILE;
const outFile = options.out ?? MCP_TOOL_FILE;
const appSource = readFileSync(appFile, 'utf8');

const readCopy = (): string | undefined => {
  try {
    return readFileSync(outFile, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;

    throw error;
  }
};

if (options.check) {
  const result = checkToolCopy(appSource, readCopy());

  if (!result.ok) {
    process.stderr.write(`${result.reason} Run \`npm run sync:tools\` in mcp/ and commit the result.\n`);
    process.exit(1);
  }

  process.stdout.write('src/tool-definitions.ts is up to date with the app.\n');
} else {
  writeFileSync(outFile, generateToolCopy(appSource));
  process.stdout.write('Wrote src/tool-definitions.ts from app/src/ai/agent/tool-definitions.ts.\n');
}
