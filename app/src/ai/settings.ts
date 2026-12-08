// Names and defaults of the AI settings. No imports: the app config and the screens use this too.

export const AI_VARIABLES = {
  // Prefixed so that a key the CRM server holds for its own features is never picked up.
  apiKey: 'KNITTING_CLAUDE_API_KEY',
  softAlert: 'KNITTING_AI_SOFT_ALERT_USD',
  hardStop: 'KNITTING_AI_HARD_STOP_USD',
} as const;

export const DEFAULT_SOFT_ALERT_USD = 70;
export const DEFAULT_HARD_STOP_USD = 90;

export const KEY_HELP =
  'Claude is not set up, so Knitting cannot research or draft. Everything else works. To add it: open Settings, then Apps, then Knitting, and fill in "Claude API key". Check the credit in the Anthropic Console first and leave auto-reload off.';

export type AiSettings = {
  apiKey?: string;
  softAlertUsd: number;
  hardStopUsd: number;
  // A limit that cannot be read stops AI tasks rather than falling back to a default.
  problem?: string;
};

export const readAiSettings = (values: Record<string, string | undefined>): AiSettings => {
  const problems: string[] = [];
  const amount = (name: string, fallback: number) => {
    const raw = values[name]?.trim();

    if (!raw) return fallback;

    const value = Number(raw);

    if (Number.isFinite(value) && value >= 0) return value;

    problems.push(`${name} is not an amount in dollars.`);

    return fallback;
  };

  const settings: AiSettings = {
    apiKey: values[AI_VARIABLES.apiKey]?.trim() || undefined,
    softAlertUsd: amount(AI_VARIABLES.softAlert, DEFAULT_SOFT_ALERT_USD),
    hardStopUsd: amount(AI_VARIABLES.hardStop, DEFAULT_HARD_STOP_USD),
  };

  if (problems.length > 0) settings.problem = `${problems.join(' ')} Fix it in the Knitting app settings.`;

  return settings;
};
