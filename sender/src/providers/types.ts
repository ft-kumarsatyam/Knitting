export const CAPABILITIES = {
  'ai.generate': 'AI research and drafting',
  'email.find': 'Email finding',
  'email.verify': 'Email verification',
} as const;

export type Capability = keyof typeof CAPABILITIES;

export const isCapability = (value: unknown): value is Capability =>
  typeof value === 'string' && Object.hasOwn(CAPABILITIES, value);

export type Field = {
  name: string;
  label: string;
  /** `url` fields decide where the key is sent, so changing one needs the password and the key again. */
  type: 'text' | 'number' | 'url';
  /** Prefilled in the form and editable; never read by the code at call time. */
  initial?: string;
  required?: boolean;
  help?: string;
};

export type Config = Record<string, string>;

export type CallContext = { config: Config; secret: string; fetch: typeof globalThis.fetch; now: () => Date };

export type CallResult = {
  output: unknown;
  /** What this call cost, from the owner's prices. 0 for allowance-based services. */
  usd: number;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
};

export type ErrorKind = 'auth' | 'rate_limit' | 'bad_request' | 'unavailable' | 'unclear';

/** `billed: 'no'` only when the provider certainly did no work; only then may a fallback run. */
export class ProviderError extends Error {
  readonly kind: ErrorKind;
  readonly billed: 'no' | 'maybe';

  constructor(kind: ErrorKind, message: string, billed: 'no' | 'maybe' = kind === 'unclear' ? 'maybe' : 'no') {
    super(message);
    this.kind = kind;
    this.billed = billed;
  }
}

export type Adapter = {
  key: string;
  label: string;
  section: 'AI' | 'Email finding and verification';
  capabilities: Capability[];
  /** The starting answer to "does using this cost money?"; the owner can change it. */
  paid: boolean;
  fields: Field[];
  secret: { label: string; required: boolean };
  /** Checks the key and address without spending anything where the service allows it. Returns a status line. */
  test(context: CallContext): Promise<string>;
  /** The most one call can cost, in dollars. */
  estimateUsd(capability: Capability, input: unknown, config: Config): number;
  invoke(capability: Capability, input: unknown, context: CallContext): Promise<CallResult>;
};
