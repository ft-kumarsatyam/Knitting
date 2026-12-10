#!/usr/bin/env node
// The Knitting MCP server over stdio, for Claude Desktop and Claude Code. No HTTP listener.
//
//   read -rs KNITTING_AGENT_API_KEY && export KNITTING_AGENT_API_KEY   (paste the "Knitting agent" key)
//   node mcp/src/main.ts
//
// The key is never put on the command line. Do not start it with `npm start` from an MCP client:
// npm writes its own lines to stdout, which breaks the protocol (README.md).
//
// stdout carries the protocol and nothing else; anything else this process says goes to stderr,
// redacted. See README.md.
import { serveStdio } from '@modelcontextprotocol/server/stdio';

import { ConfigError, readConfig } from './config.ts';
import { createCrm } from './crm.ts';
import { createProtocolServer } from './protocol.ts';
import { createShutdown } from './shutdown.ts';
import { redactSecrets } from './redact.ts';
import { createKnittingServer, startupBanner } from './server.ts';

const say = (message: string) => {
  process.stderr.write(`${redactSecrets(message, [process.env.KNITTING_AGENT_API_KEY])}\n`);
};

// Anything that would print to stdout through the console (ours or a library's) goes to stderr
// instead: one stray line on stdout breaks the client's JSON-RPC parser.
const toStderr = (...parts: unknown[]) => say(parts.map((part) => (typeof part === 'string' ? part : String(part))).join(' '));

console.log = toStderr;
console.info = toStderr;
console.debug = toStderr;

// Set once the server exists; before that there is no run to close.
let closeRun: () => Promise<void> = async () => undefined;

const shutdown = createShutdown({
  close: () => closeRun(),
  exit: (code) => process.exit(code),
  say,
});

// A setting that is wrong: nothing was started, so there is nothing to close.
const fail = (message: string): never => {
  say(`[knitting-mcp] ${message}`);
  process.exit(1);
};

// An unexpected error closes the session's run if it can (L6), then exits non-zero. A hard timer
// ends the process even when the close hangs.
process.on('uncaughtException', (error) => void shutdown.fail(`stopped on an unexpected error: ${error instanceof Error ? error.message : String(error)}`));
process.on('unhandledRejection', (error) => void shutdown.fail(`stopped on an unexpected error: ${error instanceof Error ? error.message : String(error)}`));

say(startupBanner());

const config = (() => {
  try {
    return readConfig(process.env);
  } catch (error) {
    return fail(error instanceof ConfigError ? error.message : 'The settings could not be read.');
  }
})();

const knitting = createKnittingServer({ crm: createCrm({ baseUrl: config.crmUrl, apiKey: config.apiKey }), config });

const connection = serveStdio(() => createProtocolServer(knitting), {
  onerror: (error) => say(`[knitting-mcp] protocol: ${error.message}`),
});

closeRun = async () => {
  await knitting.close();
  await connection.close().catch(() => undefined);
};

const stop = () => void shutdown.stop();

process.stdin.on('end', stop);
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

say(`[knitting-mcp] ready on stdio, CRM ${config.crmUrl}`);
