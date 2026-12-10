// "Start research run" on a company's Knitting tab. No hooks: the front component holds the state.
import { type AgentRunSummary } from 'src/ai/agent/run-list';
import { type AgentRunResult } from 'src/ai/agent/loop';
import {
  AGENT_TEXT,
  CLOSING_WORDS_LABEL,
  costLine,
  describeChain,
  describeStopAll,
  runState,
  startedLine,
  stepsLine,
} from 'src/components/agent-runs-model';
import { type RunDetailProps, RunDetailView } from 'src/components/agent-runs-view';
import { Button, Callout, Checkbox, color, ErrorMessage, Meta, Note, Section, SkeletonRows, Small, StatusTag } from 'src/components/ui';
import { type Loadable } from 'src/components/discover-view';
import { type StopAllState } from 'src/ai/agent/control';

export type AgentStartData = {
  stop: StopAllState;
  // Why Claude cannot be asked now (no key, budget stop), if it cannot.
  blocked?: string;
  // The latest run for this company, if any.
  lastRun?: AgentRunSummary;
};

export type AgentStartProps = {
  data: Loadable<AgentStartData>;
  allowDraft: boolean;
  busy: boolean;
  // The run as the page follows it while it works, if it has been found yet.
  live?: AgentRunSummary;
  cancelling: boolean;
  result?: AgentRunResult;
  // The finished run's steps, once loaded.
  finished?: RunDetailProps;
  error?: string;
  // Said after a cancel.
  notice?: string;
  onRetry: () => void;
  onAllowDraft: (allow: boolean) => void;
  onStart: () => void;
  onCancelLive: () => void;
};

export const startBlocker = (data: AgentStartData): string | undefined => {
  if (data.stop.stopped) return `${describeStopAll(data.stop).title} Turn them back on from Agent runs in the sidebar.`;

  return data.blocked;
};

export const AgentStartView = (props: AgentStartProps) => {
  const { data } = props;

  // The same frame as the research widget above it on the company's Knitting tab.
  return (
    <div style={{ minWidth: 0, width: '100%', fontSize: 13, lineHeight: '20px', color: color.text, overflowWrap: 'anywhere' }}>
      <Section title="Agent research run" description="Claude researches this company on its own, step by step, and saves a note.">
        {data.kind === 'loading' && <SkeletonRows rows={2} label="Loading agent settings" />}
        {data.kind === 'error' && <ErrorMessage message={`Could not load agent settings: ${data.message}`} onRetry={props.onRetry} />}
        {data.kind === 'ready' && <Ready {...props} data={data.data} />}
      </Section>
    </div>
  );
};

const Ready = (props: Omit<AgentStartProps, 'data'> & { data: AgentStartData }) => {
  const { data, busy, live, result } = props;
  const blocker = startBlocker(data);
  // A run that may still be going keeps its Cancel button after the page lost its answer.
  const following = busy || Boolean(live);

  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <p style={{ margin: 0 }}>{AGENT_TEXT.can}</p>
        <p style={{ margin: 0 }}>{AGENT_TEXT.drafts}</p>
        <p style={{ margin: 0, fontWeight: 500 }}>{AGENT_TEXT.cannot}</p>
        <Small>{AGENT_TEXT.limits}</Small>
      </div>

      {!busy && data.lastRun && !result && (
        <Meta
          parts={[
            `Last run here: ${runState(data.lastRun.state).word}`,
            startedLine(data.lastRun.startedAt),
            costLine(data.lastRun.costUsd, data.lastRun.maxUsd),
          ]}
        />
      )}
      {!busy && !data.lastRun && !result && <Small>No agent runs for this company yet.</Small>}

      <Checkbox
        id="knitting-agent-allow-draft"
        label="Allow up to 3 drafts (off: research and a note only)"
        checked={props.allowDraft}
        disabled={busy}
        onChange={props.onAllowDraft}
      />
      {blocker && <Callout tone="warning" title={blocker} />}
      <div>
        <Button variant="accent" onClick={props.onStart} disabled={following || Boolean(blocker)}>
          {following ? 'Running…' : 'Start research run'}
        </Button>
      </div>

      {following && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <Note role="status">
            {live
              ? `${runState(live.state).word}: ${stepsLine(live.stepCount, live.maxSteps)}, ${costLine(live.costUsd, live.maxUsd)} so far.${
                  busy ? '' : ' This page lost the answer of the run, which may still be going. You can cancel it.'
                }`
              : 'Starting. A run takes up to about 3 minutes. Keep this page open.'}
          </Note>
          {live && (
            <div>
              <Button variant="danger" disabled={props.cancelling} onClick={props.onCancelLive}>
                {props.cancelling ? 'Cancelling…' : 'Cancel this run'}
              </Button>
            </div>
          )}
        </div>
      )}

      {props.notice && <Note role="status">{props.notice}</Note>}
      {props.error && <ErrorMessage message={props.error} />}

      {result && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }} role="status">
            <strong style={{ fontWeight: 600 }}>Run ended:</strong>
            <StatusTag status={runState(result.state)} />
            <span>{`${stepsLine(result.stepCount, 0)}, ${costLine(result.costUsd, 0)} (estimate).`}</span>
          </div>
          {result.note && (
            <p style={{ margin: 0 }}>
              {/* A finished run ends with what the model said. Knitting did not check it. */}
              {result.state === 'DONE' && <strong style={{ fontWeight: 600 }}>{`${CLOSING_WORDS_LABEL}: `}</strong>}
              {result.note}
            </p>
          )}
          {!props.finished && <Small>{describeChain(result.chain).text}</Small>}
          <Small>A saved note shows under Research and lead score after you reload this page. Every run is also listed under Agent runs.</Small>
          {props.finished && <RunDetailView {...props.finished} />}
        </div>
      )}
    </>
  );
};
