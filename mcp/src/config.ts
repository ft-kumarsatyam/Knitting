// Settings come from the environment only. The key is never a tool argument, never logged, and
// never part of an error message.

export const ENV = {
  apiKey: 'KNITTING_AGENT_API_KEY',
  crmUrl: 'KNITTING_CRM_URL',
  maxSteps: 'KNITTING_MCP_MAX_STEPS',
  // The same names as the app's AI settings, so the owner can copy the values across.
  softAlert: 'KNITTING_AI_SOFT_ALERT_USD',
  hardStop: 'KNITTING_AI_HARD_STOP_USD',
} as const;

export const DEFAULT_CRM_URL = 'http://localhost:2020';
export const DEFAULT_MAX_STEPS = 100;
export const MAX_STEPS_LIMIT = 500;
export const DEFAULT_SOFT_ALERT_USD = 70;
export const DEFAULT_HARD_STOP_USD = 90;

// The sender (3100) and the providers service (3200). The MCP server must never talk to them.
const FORBIDDEN_PORTS = new Set(['3100', '3200']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export type Config = {
  crmUrl: string;
  apiKey: string;
  maxSteps: number;
  softAlertUsd: number;
  hardStopUsd: number;
  // A limit that cannot be read stops the writing tools rather than falling back to a default.
  budgetProblem?: string;
};

export class ConfigError extends Error {}

export const checkCrmUrl = (raw: string): string => {
  let url: URL;

  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError(`${ENV.crmUrl} is not a web address.`);
  }

  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname))) {
    throw new ConfigError(`${ENV.crmUrl} must use https unless the CRM is on this machine.`);
  }
  if (FORBIDDEN_PORTS.has(url.port)) {
    throw new ConfigError(`${ENV.crmUrl} points at port ${url.port}, which is not the CRM. This server only talks to the CRM.`);
  }
  if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    throw new ConfigError(`${ENV.crmUrl} must be just the CRM address, for example ${DEFAULT_CRM_URL}.`);
  }

  return url.origin;
};

const amount = (env: Record<string, string | undefined>, name: string, fallback: number, problems: string[]) => {
  const raw = env[name]?.trim();

  if (!raw) return fallback;

  const value = Number(raw);

  if (Number.isFinite(value) && value >= 0) return value;

  problems.push(`${name} is not an amount in dollars.`);

  return fallback;
};

export const readConfig = (env: Record<string, string | undefined>): Config => {
  const apiKey = env[ENV.apiKey]?.trim();

  if (!apiKey) {
    throw new ConfigError(
      `Set ${ENV.apiKey} to the CRM API key that has the "Knitting agent" role (see docs/OWNER_TASKS.md). Never use an Admin key.`,
    );
  }
  if (/\s/.test(apiKey)) throw new ConfigError(`${ENV.apiKey} has spaces in it, so it is not an API key.`);

  const rawSteps = env[ENV.maxSteps]?.trim();
  const maxSteps = rawSteps ? Number(rawSteps) : DEFAULT_MAX_STEPS;

  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > MAX_STEPS_LIMIT) {
    throw new ConfigError(`${ENV.maxSteps} must be a whole number from 1 to ${MAX_STEPS_LIMIT}.`);
  }

  const problems: string[] = [];
  const config: Config = {
    crmUrl: checkCrmUrl(env[ENV.crmUrl]?.trim() || DEFAULT_CRM_URL),
    apiKey,
    maxSteps,
    softAlertUsd: amount(env, ENV.softAlert, DEFAULT_SOFT_ALERT_USD, problems),
    hardStopUsd: amount(env, ENV.hardStop, DEFAULT_HARD_STOP_USD, problems),
  };

  if (problems.length > 0) config.budgetProblem = `${problems.join(' ')} Fix it in the MCP server's settings.`;

  return config;
};
