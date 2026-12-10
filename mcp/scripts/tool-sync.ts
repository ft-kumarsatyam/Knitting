// The rule behind `npm run sync:tools` and `npm run check:tools` (AGENT_PLAN B2): src/tool-definitions.ts
// is the app's single schema source, app/src/ai/agent/tool-definitions.ts, byte for byte, under a
// header that says it is generated. Pure functions, so a test can check the rule without a child process.

export const APP_TOOL_FILE = new URL('../../app/src/ai/agent/tool-definitions.ts', import.meta.url);
export const MCP_TOOL_FILE = new URL('../src/tool-definitions.ts', import.meta.url);

export const GENERATED_HEADER = [
  '// GENERATED, DO NOT EDIT. A copy of app/src/ai/agent/tool-definitions.ts made by `npm run sync:tools`',
  '// in mcp/. Change the app file, then run `npm run sync:tools`; `npm run check:tools` (and CI) fails',
  '// whenever this copy differs from the app file.',
  '',
  '',
].join('\n');

export const generateToolCopy = (appSource: string): string => GENERATED_HEADER + appSource;

export type CopyCheck = { ok: true } | { ok: false; reason: string };

export const checkToolCopy = (appSource: string, copy: string | undefined): CopyCheck => {
  if (copy === undefined) return { ok: false, reason: 'src/tool-definitions.ts is missing.' };
  if (!copy.startsWith(GENERATED_HEADER)) {
    return { ok: false, reason: 'src/tool-definitions.ts does not start with the generated header, so it was edited by hand.' };
  }
  if (copy !== generateToolCopy(appSource)) {
    return { ok: false, reason: 'src/tool-definitions.ts differs from app/src/ai/agent/tool-definitions.ts.' };
  }

  return { ok: true };
};
