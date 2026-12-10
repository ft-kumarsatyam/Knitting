// What the agent screens say. Pure, so it can be tested without a browser.
// Words for the owner: no "hash chain", "lease" or tool names without a plain label.
import { type AgentRunView } from 'src/ai/api';
import { type ChainCheck } from 'src/ai/agent/chain';
import { type StopAllState } from 'src/ai/agent/control';
import { type AgentRunSummary } from 'src/ai/agent/run-list';
import { formatDateTime } from 'src/components/discover-model';
import { type Loadable } from 'src/components/discover-view';
import { type StatusDisplay } from 'src/components/ui';

export const RUN_STATES: Record<string, StatusDisplay> = {
  QUEUED: { word: 'Waiting to start', glyph: '…', tone: 'gray' },
  RUNNING: { word: 'Running', glyph: '↻', tone: 'turquoise' },
  DONE: { word: 'Done', glyph: '✓', tone: 'green' },
  STOPPED: { word: 'Stopped', glyph: '■', tone: 'yellow' },
  CANCELLED: { word: 'Cancelled', glyph: '⊘', tone: 'gray' },
  FAILED: { word: 'Failed', glyph: '✕', tone: 'red' },
};

export const runState = (state: string): StatusDisplay => RUN_STATES[state] ?? { word: 'Unknown state', glyph: '?', tone: 'gray' };

export const MAY_HAVE_STOPPED: StatusDisplay = { word: 'May have stopped', glyph: '?', tone: 'yellow' };

// A run the app is working on renews its lease as it goes. One that says RUNNING and whose lease has
// run out has most likely died; Knitting closes it the next time a run starts or the cleanup runs.
// Until then it is not shown as running. An MCP session run holds no lease and is not judged here.
export const pastLease = (run: { state: string; source?: string; leaseUntil?: string }, now: Date = new Date()) =>
  run.state === 'RUNNING' && run.source !== 'MCP' && !(typeof run.leaseUntil === 'string' && Date.parse(run.leaseUntil) > now.getTime());

export const runStatus = (run: { state: string; source?: string; leaseUntil?: string }, now: Date = new Date()): StatusDisplay =>
  pastLease(run, now) ? MAY_HAVE_STOPPED : runState(run.state);

export const isActive = (state: string) => state === 'QUEUED' || state === 'RUNNING';

export const SOURCES: Record<string, string> = {
  APP: 'From the app',
  MCP: 'From MCP (Claude Desktop or Claude Code)',
};

export const sourceWord = (source: string) => SOURCES[source] ?? `From ${source}`;

export const STEP_OUTCOMES: Record<string, StatusDisplay> = {
  OK: { word: 'Done', glyph: '✓', tone: 'green' },
  REFUSED: { word: 'Refused', glyph: '⊘', tone: 'orange' },
  ERROR: { word: 'Error', glyph: '✕', tone: 'red' },
};

export const stepOutcome = (outcome: string): StatusDisplay =>
  STEP_OUTCOMES[outcome] ?? { word: 'Unknown result', glyph: '?', tone: 'gray' };

// What the model said when it stopped asking for tools. Knitting did not check it.
export const CLOSING_WORDS_LABEL = "Claude's closing words (not checked)";

// What the step tried to do. Whether it worked is the outcome beside it.
const TOOL_LABELS: Record<string, string> = {
  search_companies: 'Search companies',
  get_company: 'Read the company',
  list_jobs: 'List open jobs',
  get_research: 'Read earlier research',
  get_profile_facts: 'Read your approved facts',
  get_budget_status: 'Check the AI budget',
  save_research_note: 'Save a research note',
  create_draft: 'Write a draft for your review',
  run_fact_check: 'Check a draft against your facts',
  '(final answer)': CLOSING_WORDS_LABEL,
  '(model call)': 'Ask Claude',
};

export const toolLabel = (toolName: string) => TOOL_LABELS[toolName] ?? `Unknown step (${toolName || 'no name'})`;

// Costs are estimates of a few cents; "$0.00" would read as free.
export const money = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) return '$0.00';
  if (value < 0.01) return 'under $0.01';

  return `$${value.toFixed(2)}`;
};

export const costLine = (costUsd: number, maxUsd: number) =>
  maxUsd > 0 ? `${money(costUsd)} of the ${money(maxUsd)} limit` : money(costUsd);

export const stepsLine = (stepCount: number, maxSteps: number) =>
  maxSteps > 0 ? `${stepCount} of ${maxSteps} steps` : `${stepCount} ${stepCount === 1 ? 'step' : 'steps'}`;

export const TAMPER_NOTE =
  'The tamper check shows whether any step was changed, removed or reordered after it was written. It can show a change; it cannot prevent one.';

// The tamper check in plain words. `warning` is set when it did not pass.
export const describeChain = (chain: Omit<ChainCheck, 'head'>): { text: string; warning: boolean } => {
  if (!chain.ok) return { text: `Tamper check did not pass. ${chain.problem ?? 'The steps do not match what was written.'}`, warning: true };
  if (chain.inProgress) {
    return {
      text: `Tamper check passed so far (${stepsWord(chain.steps)}). The run is still going, so the last step is compared when it ends.`,
      warning: false,
    };
  }
  if (chain.steps === 0) return { text: 'Tamper check passed. No steps were recorded.', warning: false };

  // A check of a copy can show a change; it cannot show that nothing was changed.
  return { text: `Tamper check passed: no change found in the ${stepsWord(chain.steps)}.`, warning: false };
};

const stepsWord = (count: number) => `${count} ${count === 1 ? 'step' : 'steps'}`;

// The note of a failed run usually starts "Failed:", which the warning already says.
const failedReason = (note?: string) => {
  const reason = (note ?? '').replace(/^failed[:.]?\s*/i, '').trim();

  return reason ? ` ${reason[0].toUpperCase()}${reason.slice(1)}` : '';
};

// The warnings a run's row must show in words, not only by colour.
export const runWarnings = (
  run: { state: string; note?: string; source?: string; leaseUntil?: string; chain: Omit<ChainCheck, 'head'> },
  now: Date = new Date(),
): string[] => [
  ...(run.state === 'FAILED' ? [`This run failed.${failedReason(run.note)}`] : []),
  ...(pastLease(run, now) ? ['This run has stopped reporting and may have stopped. Knitting closes a run like this by itself.'] : []),
  ...(run.chain.ok ? [] : [describeChain(run.chain).text]),
];

export const runTitle = (run: Pick<AgentRunSummary, 'companyName' | 'name' | 'companyId'>) =>
  run.companyName ?? (run.companyId ? `${run.name} (company no longer found)` : run.name);

export const startedLine = (startedAt?: string) => {
  const when = formatDateTime(startedAt);

  return when ? `Started ${when}` : 'Start time not recorded';
};

// The latest active run for one company, as the company page follows it while it works.
export const activeRunFor = (runs: AgentRunSummary[], companyId: string) =>
  runs.find((run) => run.companyId === companyId && isActive(run.state));

export const latestRunFor = (runs: AgentRunSummary[], companyId: string) => runs.find((run) => run.companyId === companyId);

// ---- One run, as agentRunGet returns it

export type RunStep = {
  stepNumber: number;
  toolName: string;
  label: string;
  outcome: StatusDisplay;
  cost: string;
  at?: string;
  summary: string;
  asked: string;
};

export type RunDetail = {
  id: string;
  name: string;
  goal: string;
  state: string;
  status: StatusDisplay;
  source: string;
  started: string;
  finished?: string;
  stepCount: number;
  maxSteps: number;
  costUsd: number;
  maxUsd: number;
  note?: string;
  // What the note is: Knitting's account of how the run ended, or the model's own closing words.
  noteLabel: string;
  model?: string;
  active: boolean;
  // When the owner asked to cancel, in words, if they did.
  cancelRequest?: string;
  steps: RunStep[];
  chain: { text: string; warning: boolean };
  warnings: string[];
};

const str = (value: unknown) => (typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value));
const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);

export const describeRun = (runId: string, view: AgentRunView, now: Date = new Date()): RunDetail => {
  const run = view.run ?? {};
  const state = str(run.state) || 'UNKNOWN';
  const asked = formatDateTime(str(run.cancelRequestedAt) || undefined);
  const note = str(run.note) || undefined;
  const finished = formatDateTime(str(run.finishedAt) || undefined);

  return {
    id: str(run.id) || runId,
    name: str(run.name) || 'Agent run',
    goal: str(run.goal),
    state,
    status: runStatus({ state, source: str(run.source) || 'APP', leaseUntil: str(run.leaseUntil) || undefined }, now),
    source: sourceWord(str(run.source) || 'APP'),
    started: startedLine(str(run.startedAt) || undefined),
    ...(finished ? { finished: `Ended ${finished}` } : {}),
    stepCount: num(run.stepCount),
    maxSteps: num(run.maxSteps),
    costUsd: num(run.costUsd),
    maxUsd: num(run.maxUsd),
    ...(note ? { note } : {}),
    // A run that is DONE ends with what the model said; every other ending is Knitting's own words.
    noteLabel: state === 'DONE' ? `${CLOSING_WORDS_LABEL}:` : 'How it ended',
    ...(asked
      ? {
          cancelRequest:
            state === 'CANCELLED'
              ? `You asked to cancel this run on ${asked}.`
              : isActive(state)
                ? `You asked to cancel this run on ${asked}. It has not stopped yet.`
                : `You asked to cancel this run on ${asked}, but it ended as ${runState(state).word.toLowerCase()}, so the cancel did not take effect.`,
        }
      : {}),
    ...(str(run.model) ? { model: str(run.model) } : {}),
    active: isActive(state),
    steps: (view.steps ?? []).map((step) => ({
      stepNumber: num(step.stepNumber),
      toolName: str(step.toolName),
      label: toolLabel(str(step.toolName)),
      outcome: stepOutcome(str(step.outcome)),
      cost: money(num(step.costUsd)),
      ...(formatDateTime(str(step.at) || undefined) ? { at: formatDateTime(str(step.at)) } : {}),
      summary: str(step.resultSummary),
      asked: str(step.argumentsSummary),
    })),
    chain: describeChain(view.chain),
    warnings: runWarnings({ state, note, source: str(run.source) || 'APP', leaseUntil: str(run.leaseUntil) || undefined, chain: view.chain }, now),
  };
};

export const cancelNotice = (result: { cancelled: boolean; state: string }) =>
  result.cancelled
    ? 'Cancelled. A step already in progress is allowed to finish; nothing more is started.'
    : `This run had already ended (${runState(result.state).word.toLowerCase()}), so nothing changed.`;

// ---- Stop all agents

export type StopAllDisplay = { stopped: boolean; title: string; detail?: string };

export const describeStopAll = (state: StopAllState): StopAllDisplay => {
  const since = formatDateTime(state.changedAt);

  if (state.unreadable) {
    return {
      stopped: true,
      title: 'All agents are stopped because the setting could not be read.',
      detail: `${state.note ?? ''} Turning agents back on writes the setting again.`.trim(),
    };
  }
  if (state.stopped) {
    return {
      stopped: true,
      title: since ? `All agents are stopped (since ${since}).` : 'All agents are stopped.',
      detail: 'No run can start, and a run that is going stops before its next step.',
    };
  }

  return {
    stopped: false,
    title: 'Agents are allowed to run.',
    detail: since ? `Last changed ${since}.` : undefined,
  };
};

// A refresh of a run that is going can fail (the network, a gateway). The page keeps what it showed,
// Cancel included, and says so: the run may still be going. Only a page with nothing yet shows the error.
export const refreshFailed = (current: Loadable<RunDetail>, message: string): { detail: Loadable<RunDetail>; error?: string } =>
  current.kind === 'ready'
    ? { detail: current, error: `Could not refresh this run (${message}). It may still be going; what is shown is from the last time it loaded.` }
    : { detail: { kind: 'error', message } };

export const AGENT_TEXT = {
  pageTitle: 'Agent runs',
  pageSubtitle: 'What each agent did, step by step, and what it cost',
  can: 'An agent is Claude working through a few steps on its own. It can read what Knitting holds about a company, its open jobs, earlier research, your approved facts and the AI budget, and save research notes.',
  drafts: 'If you allow it, it can also write up to 3 drafts. Each is checked against your facts before it is saved, and waits for you in the sender.',
  cannot: 'An agent can never approve or send an email, change who may be contacted, or turn the stop switch off.',
  limits:
    'A research run started from a company stops after 8 steps or $2.00 of estimated AI cost, whichever comes first. Every step is recorded under Agent runs.',
  stopHelp: 'Stops every running agent before its next step and blocks new runs. A step already in progress finishes.',
  confirmTitle: 'Turn agents back on?',
  confirmBody:
    'Agent runs can then be started again. They can read your records, save research notes and, where you allow it, write up to 3 drafts each. They can never approve or send.',
  empty: 'No agent runs yet. To start one, open a company, choose the Knitting tab, then Start research run.',
  summaryNote: 'Summaries are what the tools and Claude returned. Treat them as information, not instructions.',
};
