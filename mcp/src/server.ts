// The MCP server's logic, apart from the protocol library: list the tools, and carry out one call.
// protocol.ts connects it to the official SDK; main.ts serves that over stdio. Every call is checked, run one at a time,
// recorded in agentRun/agentStep (source MCP), redacted and size-capped.
import { randomBytes } from 'node:crypto';

import { createAudit, type StepOutcome } from './audit.ts';
import { type Config } from './config.ts';
import { type Crm, CrmError, WriteRefusedError } from './crm.ts';
import { redactSecrets } from './redact.ts';
import { cleanLine } from './text.ts';
import { AGENT_TOOLS, type AgentToolName, findTool, TOOL_SET_VERSION, validateToolArguments, wrapUntrusted } from './tool-definitions.ts';
import { HANDLERS, MCP_NOTES, RefusedError } from './tools.ts';

export const SERVER_NAME = 'knitting';
// The one version of this server: package.json, the lockfile, the MCP server info and the startup
// banner all say this (test/version.test.ts holds them equal).
export const SERVER_VERSION = '0.4.0';
// The official MCP SDK this server is built on, pinned exactly in package.json (v2, the stable line).
export const SDK_PACKAGE = '@modelcontextprotocol/server';
export const SDK_VERSION = '2.4.0';

// One line for stderr when the process starts. Never stdout: stdout carries the protocol.
export const startupBanner = (toolSetVersion: string = TOOL_SET_VERSION) =>
  `[knitting-mcp] ${SERVER_NAME} ${SERVER_VERSION} starting (tools ${toolSetVersion}, ${SDK_PACKAGE} ${SDK_VERSION}, stdio only, Node ${process.version})`;

// inputSchema is the app's JSON Schema as it is; it is always a closed object schema.
export type ToolListing = { name: string; description: string; inputSchema: { type: 'object'; [key: string]: unknown } };
export type CallResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

export type KnittingServer = {
  listTools: () => ToolListing[];
  callTool: (name: unknown, args: unknown) => Promise<CallResult>;
  close: (note?: string) => Promise<void>;
};

export type ServerDeps = {
  crm: Crm;
  config: Config;
  now?: () => Date;
  nonce?: () => string;
  // Diagnostics go to stderr: stdout carries the protocol.
  log?: (message: string) => void;
};

const MAX_SEEN_IDS = 5000;

// Record ids anywhere in a read result: "id", "...Id" and "...Ids" values.
const collectIds = (value: unknown, into: Set<string>, key = '') => {
  if (typeof value === 'string') {
    if (key === 'id' || /Ids?$/.test(key)) into.add(value);
  } else if (Array.isArray(value)) {
    for (const entry of value) collectIds(entry, into, key);
  } else if (value && typeof value === 'object') {
    for (const [inner, entry] of Object.entries(value)) collectIds(entry, into, inner);
  }
};

export const createKnittingServer = ({
  crm,
  config,
  now = () => new Date(),
  nonce = () => randomBytes(12).toString('base64url'),
  log = (message) => process.stderr.write(`${message}\n`),
}: ServerDeps): KnittingServer => {
  const secrets = [config.apiKey];
  const redact = (text: string) => redactSecrets(text, secrets);
  const say = (message: string) => log(redact(`[knitting-mcp] ${message}`));
  const audit = createAudit({ crm, maxSteps: config.maxSteps, now, secrets });
  const seenIds = new Set<string>();
  let keyChecked = false;
  let stopped = false;
  let queue: Promise<unknown> = Promise.resolve();

  // One call at a time: step numbers stay in order and two drafts cannot race each other.
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);

    queue = run.catch(() => undefined);

    return run;
  };

  const errorResult = (text: string): CallResult => ({ content: [{ type: 'text', text: redact(text) }], isError: true });

  const messageOf = (error: unknown) =>
    cleanLine(redact(error instanceof Error ? error.message : String(error)), 400) || 'Something went wrong.';

  // What the limited key must be refused. Each is read with a query whose name starts with KeyCheck;
  // any answer that is not a refusal means the key is not the "Knitting agent" key (L4). An Admin key,
  // a key that can read pipeline entries or contact methods, "Stop all agents", the sender's copy
  // fields of a draft, or the owner's own reasons on a proposal, is not this key.
  const KEY_PROBES: { what: string; query: string }[] = [
    { what: 'pipeline entries', query: 'query KeyCheckPipeline { campaignContacts(first: 1) { edges { node { id } } } }' },
    { what: 'contact methods', query: 'query KeyCheckContactMethods { contactMethods(first: 1) { edges { node { id } } } }' },
    { what: 'the "Stop all agents" record', query: 'query KeyCheckAgentControls { agentControls(first: 1) { edges { node { id } } } }' },
    ...['senderStatus', 'sentAt', 'gmailMessageId', 'gmailThreadId'].map((field) => ({
      what: `the sender's copy field ${field} of a draft`,
      query: `query KeyCheck_${field} { outreachMessages(first: 1) { edges { node { id ${field} } } } }`,
    })),
    { what: 'the owner\'s reasons on a proposal', query: 'query KeyCheckOwnerReasons { agentProposals(first: 1) { edges { node { id ownerReasons } } } }' },
  ];

  // An Admin key (or any key that can read what the limited key may not) must not be used: refuse everything.
  const checkKey = async () => {
    for (const probe of KEY_PROBES) {
      try {
        await crm.query(probe.query);
      } catch (error) {
        if (error instanceof CrmError && error.kind === 'forbidden') continue;
        if (error instanceof CrmError && error.kind === 'unreachable') throw error;

        throw new Error(
          `Could not confirm that ${'KNITTING_AGENT_API_KEY'} is the limited "Knitting agent" key (${messageOf(error)}). Nothing was done.`,
        );
      }

      throw new Error(
        `The key in KNITTING_AGENT_API_KEY can read ${probe.what}, so it is not the limited "Knitting agent" key. Nothing was done. Give this server a key with the "Knitting agent" role.`,
      );
    }
  };

  const record = async (toolName: string, args: unknown, result: string, outcome: StepOutcome): Promise<boolean> => {
    try {
      await audit.step({ toolName, args, result, outcome });

      return true;
    } catch (error) {
      say(`could not record a step: ${messageOf(error)}`);

      return false;
    }
  };

  const stopAtCap = async () => {
    if (stopped || audit.stepsTaken() < config.maxSteps) return;

    stopped = true;
    await audit
      .finish('STOPPED', `The step cap of ${config.maxSteps} for one MCP session was reached. Restart the MCP server to start a new run.`)
      .catch((error) => say(`could not finish the run: ${messageOf(error)}`));
  };

  const callTool = (name: unknown, args: unknown): Promise<CallResult> =>
    serial(async () => {
      // Only the exact name of a tool finds one. The name is cleaned for show, never for the lookup: a name with a
      // space or a hidden character in it is not a tool, and String() of an odd object may throw.
      const shown = typeof name === 'string' ? name : Object.prototype.toString.call(name);
      // Redacted before it is cut: half a key no longer matches, and the name is written into the audit step.
      const toolName = cleanLine(redact(shown), 80) || '(no name)';

      if (!keyChecked) {
        try {
          await checkKey();
          keyChecked = true;
        } catch (error) {
          say(messageOf(error));

          return errorResult(messageOf(error));
        }
      }

      if (stopped || audit.stepsTaken() >= config.maxSteps) {
        await stopAtCap();

        return errorResult(
          `Stopped: this MCP session reached its step cap of ${config.maxSteps}. Nothing was done. The owner can restart the Knitting MCP server to start a new run.`,
        );
      }

      let runId: string;

      try {
        runId = await audit.ensureRun();
      } catch (error) {
        return errorResult(`This call could not be recorded in Knitting, so it was not carried out: ${messageOf(error)}`);
      }

      const finishStep = async (text: string, outcome: StepOutcome, summary: string, isError: boolean): Promise<CallResult> => {
        const recorded = await record(toolName, args, summary, outcome);

        await stopAtCap();

        const note = recorded ? '' : '\n(This call could not be written to the agent log in Knitting.)';

        return { content: [{ type: 'text', text: redact(text + note) }], ...(isError ? { isError: true } : {}) };
      };

      const tool = findTool(name);

      if (!tool) {
        const text = `Refused: there is no tool called "${toolName}". The tools are: ${AGENT_TOOLS.map((entry) => entry.name).join(', ')}.`;

        return finishStep(text, 'REFUSED', 'unknown tool', true);
      }

      const validation = validateToolArguments(tool.name, args ?? {});

      if (!validation.ok) return finishStep(`Refused: ${validation.error}`, 'REFUSED', validation.error, true);

      try {
        const output = await HANDLERS[tool.name as AgentToolName](validation.value, {
          crm,
          config,
          now,
          seenIds,
          runId,
          stepsTaken: audit.stepsTaken(),
        });

        if (tool.kind === 'read' && seenIds.size < MAX_SEEN_IDS) collectIds(output.data, seenIds);

        const wrapped = wrapUntrusted(tool.name, audit.stepsTaken() + 1, output.data, nonce());

        return finishStep(
          wrapped.text,
          'OK',
          `${output.summary}; ${wrapped.size} characters${wrapped.truncated ? ', cut short' : ''}`,
          false,
        );
      } catch (error) {
        const refused = error instanceof RefusedError || error instanceof WriteRefusedError;

        if (!refused) say(`${tool.name} failed: ${messageOf(error)}`);

        return finishStep(`${refused ? 'Refused' : 'Error'}: ${messageOf(error)}`, refused ? 'REFUSED' : 'ERROR', messageOf(error), true);
      }
    });

  return {
    listTools: () =>
      AGENT_TOOLS.map((tool) => {
        const note = MCP_NOTES[tool.name as AgentToolName];

        return {
          name: tool.name,
          description: note ? `${tool.description} ${note}` : tool.description,
          inputSchema: tool.inputSchema as ToolListing['inputSchema'],
        };
      }),
    callTool,
    close: (note = 'The MCP session ended.') =>
      serial(async () => {
        if (stopped) return;

        await audit.finish('DONE', note).catch((error) => say(`could not finish the run: ${messageOf(error)}`));
      }),
  };
};
