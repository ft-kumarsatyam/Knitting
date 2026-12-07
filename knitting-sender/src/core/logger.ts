export type LogFields = Record<string, unknown>;

export type Logger = {
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
};

const SECRET_KEY = /token|secret|password|authorization|cookie|api[_-]?key|code$/i;

/** Drops any field whose name looks like a secret. Message bodies are never logged by callers. */
export const redact = (fields: LogFields = {}): LogFields =>
  Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, SECRET_KEY.test(name) ? '[redacted]' : value]));

const write = (level: string, message: string, fields?: LogFields) =>
  process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), level, message, ...redact(fields) })}\n`);

export const consoleLogger: Logger = {
  info: (message, fields) => write('info', message, fields),
  warn: (message, fields) => write('warn', message, fields),
  error: (message, fields) => write('error', message, fields),
};

export const silentLogger: Logger = { info: () => undefined, warn: () => undefined, error: () => undefined };
