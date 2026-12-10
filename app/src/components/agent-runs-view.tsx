// The Agent runs page: the "Stop all agents" switch, the latest runs, and one run's steps.
// No hooks here: the front component holds the state, so tests can render and press buttons.
import { type AgentRunList, type AgentRunSummary } from 'src/ai/agent/run-list';
import { type StopAllState } from 'src/ai/agent/control';
import { type Loadable } from 'src/components/discover-view';
import {
  AGENT_TEXT,
  costLine,
  describeStopAll,
  type RunDetail,
  runStatus,
  runTitle,
  runWarnings,
  sourceWord,
  startedLine,
  stepsLine,
  TAMPER_NOTE,
} from 'src/components/agent-runs-model';
import {
  Button,
  Callout,
  color,
  ErrorMessage,
  focusNode,
  List,
  ListRow,
  Meta,
  Note,
  PageHeader,
  pageStyle,
  radius,
  Section,
  SkeletonRows,
  Small,
  StatusTag,
} from 'src/components/ui';

const Warning = ({ text }: { text: string }) => (
  <p style={{ margin: 0, fontSize: 12, lineHeight: '18px', color: color.danger }}>
    <span aria-hidden="true">{'⚠︎ '}</span>
    <strong style={{ fontWeight: 600 }}>Warning: </strong>
    {text}
  </p>
);

// ---- Stop all agents

export type StopAllProps = {
  stop: Loadable<StopAllState>;
  busy: boolean;
  confirming: boolean;
  error?: string;
  // Set after the setting changed or the confirmation closed, so focus goes to the switch's button.
  returnFocus?: boolean;
  onRetry: () => void;
  onStopAll: () => void;
  onAskResume: () => void;
  onConfirmResume: () => void;
  onCancelResume: () => void;
};

export const StopAllControl = (props: StopAllProps) => {
  const { stop } = props;

  if (stop.kind === 'loading') return <SkeletonRows rows={1} label="Checking whether agents may run" />;
  if (stop.kind === 'error') {
    return <ErrorMessage message={`Could not read the Stop all agents setting: ${stop.message}`} onRetry={props.onRetry} />;
  }

  const shown = describeStopAll(stop.data);

  return (
    <section
      aria-label="Stop all agents"
      style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 12, border: `1px solid ${color.outline}`, borderRadius: radius }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <StatusTag
          status={shown.stopped ? { word: 'Stopped', glyph: '■', tone: 'red' } : { word: 'Allowed', glyph: '✓', tone: 'green' }}
        />
        <p role="status" style={{ margin: 0, fontWeight: 600, flex: '1 1 240px' }}>
          {shown.title}
        </p>
        {!shown.stopped && (
          <Button
            variant="danger"
            takeFocus={props.returnFocus}
            disabled={props.busy}
            onClick={props.onStopAll}
            ariaDescribedBy="knitting-stop-all-help"
          >
            {props.busy ? 'Stopping…' : 'Stop all agents'}
          </Button>
        )}
        {shown.stopped && !props.confirming && (
          <Button takeFocus={props.returnFocus} disabled={props.busy} onClick={props.onAskResume}>
            Turn agents back on
          </Button>
        )}
      </div>
      {shown.detail && <Small>{shown.detail}</Small>}
      {!shown.stopped && (
        <span id="knitting-stop-all-help" style={{ fontSize: 12, lineHeight: '16px', color: color.tertiary }}>
          {AGENT_TEXT.stopHelp}
        </span>
      )}
      {shown.stopped && props.confirming && (
        <div
          role="group"
          aria-labelledby="knitting-resume-title"
          style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 12, borderRadius: radius, background: color.surface }}
        >
          <h3 id="knitting-resume-title" ref={focusNode} tabIndex={-1} style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>
            {AGENT_TEXT.confirmTitle}
          </h3>
          <p style={{ margin: 0, color: color.secondary }}>{AGENT_TEXT.confirmBody}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <Button variant="accent" disabled={props.busy} onClick={props.onConfirmResume}>
              {props.busy ? 'Turning on…' : 'Yes, turn agents back on'}
            </Button>
            <Button disabled={props.busy} onClick={props.onCancelResume}>
              Keep them stopped
            </Button>
          </div>
        </div>
      )}
      {props.error && <ErrorMessage message={props.error} />}
    </section>
  );
};

// ---- The list

const RunRow = ({ run, onOpen, now }: { run: AgentRunSummary; onOpen: (runId: string) => void; now?: Date }) => {
  const title = runTitle(run);
  const warnings = runWarnings(run, now);

  return (
    <ListRow
      title={title}
      status={<StatusTag status={runStatus(run, now)} />}
      action={
        <Button small onClick={() => onOpen(run.id)} ariaLabel={`Open run: ${title}, ${startedLine(run.startedAt).replace(/^S/, 's')}`}>
          Open
        </Button>
      }
    >
      <Meta parts={[sourceWord(run.source), stepsLine(run.stepCount, run.maxSteps), costLine(run.costUsd, run.maxUsd), startedLine(run.startedAt)]} />
      {warnings.map((warning) => (
        <Warning key={warning} text={warning} />
      ))}
    </ListRow>
  );
};

export const RunList = ({
  runs,
  onRetry,
  onOpen,
  now,
}: {
  runs: Loadable<AgentRunList>;
  onRetry: () => void;
  onOpen: (runId: string) => void;
  // The time the list is judged at (a lease that has run out). Default: now.
  now?: Date;
}) => {
  if (runs.kind === 'loading') return <SkeletonRows label="Loading agent runs" />;
  if (runs.kind === 'error') return <ErrorMessage message={`Could not load agent runs: ${runs.message}`} onRetry={onRetry} />;
  if (runs.data.runs.length === 0) return <Note>{AGENT_TEXT.empty}</Note>;

  const problems = runs.data.runs.filter((run) => runWarnings(run, now).length > 0).length;

  return (
    <>
      {problems > 0 && (
        <Callout tone="warning" role="status" title={`${problems} ${problems === 1 ? 'run needs' : 'runs need'} a look.`}>
          Each one says why below: it failed, it may have stopped, or its tamper check did not pass.
        </Callout>
      )}
      <List label="Agent runs">
        {runs.data.runs.map((run) => (
          <RunRow key={run.id} run={run} onOpen={onOpen} now={now} />
        ))}
      </List>
      {runs.data.runs.length >= runs.data.limit && <Small>{`Showing the latest ${runs.data.limit} runs.`}</Small>}
    </>
  );
};

// ---- One run

export type RunDetailProps = {
  detail: Loadable<RunDetail>;
  cancelling: boolean;
  notice?: string;
  error?: string;
  // Heading level and focus: on its own page the heading takes focus when it opens.
  takeFocus?: boolean;
  onRetry: () => void;
  onCancel: () => void;
};

export const RunDetailView = (props: RunDetailProps) => {
  const { detail } = props;

  if (detail.kind === 'loading') return <SkeletonRows label="Loading the run" />;
  if (detail.kind === 'error') return <ErrorMessage message={`Could not load this run: ${detail.message}`} onRetry={props.onRetry} />;

  const run = detail.data;
  const share = run.maxUsd > 0 ? Math.min(run.costUsd, run.maxUsd) : 0;

  return (
    <article aria-labelledby="knitting-run-title" style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <h2
          id="knitting-run-title"
          ref={props.takeFocus ? focusNode : undefined}
          tabIndex={props.takeFocus ? -1 : undefined}
          style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: '24px' }}
        >
          {run.name}
        </h2>
        <StatusTag status={run.status} />
      </div>
      <Meta parts={[run.source, run.started, run.finished, run.model]} />
      {run.warnings.map((warning) => (
        <Warning key={warning} text={warning} />
      ))}

      <dl style={{ display: 'grid', gridTemplateColumns: 'minmax(96px, max-content) 1fr', gap: '4px 16px', margin: 0 }}>
        <dt style={{ color: color.tertiary }}>Goal</dt>
        <dd style={{ margin: 0 }}>{run.goal || 'Not recorded'}</dd>
        <dt style={{ color: color.tertiary }}>Cost</dt>
        <dd style={{ margin: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <span>{costLine(run.costUsd, run.maxUsd)} (estimate)</span>
          {run.maxUsd > 0 && (
            <meter
              min={0}
              max={run.maxUsd}
              value={share}
              aria-label={`Cost against the limit: ${costLine(run.costUsd, run.maxUsd)}`}
              style={{ width: 120 }}
            />
          )}
        </dd>
        <dt style={{ color: color.tertiary }}>Steps</dt>
        <dd style={{ margin: 0 }}>{stepsLine(run.stepCount, run.maxSteps)}</dd>
        {run.note && (
          <>
            <dt style={{ color: color.tertiary }}>{run.noteLabel}</dt>
            <dd style={{ margin: 0 }}>{run.note}</dd>
          </>
        )}
        {run.cancelRequest && (
          <>
            <dt style={{ color: color.tertiary }}>Cancel</dt>
            <dd style={{ margin: 0 }}>{run.cancelRequest}</dd>
          </>
        )}
      </dl>

      {run.active && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <Button variant="danger" disabled={props.cancelling} onClick={props.onCancel} ariaDescribedBy="knitting-cancel-help">
            {props.cancelling ? 'Cancelling…' : 'Cancel this run'}
          </Button>
          <span id="knitting-cancel-help" style={{ fontSize: 12, color: color.tertiary }}>
            A step already in progress finishes; nothing more is started.
          </span>
        </div>
      )}
      {props.notice && <Note role="status">{props.notice}</Note>}
      {props.error && <ErrorMessage message={props.error} />}

      <Callout tone={run.chain.warning ? 'warning' : 'neutral'} role={run.chain.warning ? 'alert' : undefined}>
        {run.chain.text}
      </Callout>
      <Small>{TAMPER_NOTE}</Small>

      <Section title="Steps" description={AGENT_TEXT.summaryNote}>
        {run.steps.length === 0 ? (
          <Note>{run.active ? 'No steps yet. This page updates every few seconds while the run is going.' : 'No steps were recorded.'}</Note>
        ) : (
          <ol aria-label="Steps of this run" style={{ margin: 0, padding: 0, listStyle: 'none', borderTop: `1px solid ${color.line}` }}>
            {run.steps.map((step) => (
              <li key={step.stepNumber} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '8px 4px', borderBottom: `1px solid ${color.line}` }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontWeight: 500 }}>{`Step ${step.stepNumber}: ${step.label}`}</span>
                  <StatusTag status={step.outcome} />
                </div>
                <Meta parts={[`Cost ${step.cost}`, step.at]} />
                {step.summary && <p style={{ margin: 0, color: color.secondary, whiteSpace: 'pre-wrap' }}>{step.summary}</p>}
                <details>
                  <summary style={{ cursor: 'pointer', fontSize: 12, color: color.tertiary }}>Details</summary>
                  <p style={{ margin: 0, fontSize: 12, color: color.tertiary }}>
                    {'Tool: '}
                    <code style={{ fontFamily: 'var(--t-code-font-family, ui-monospace, monospace)' }}>{step.toolName || 'none'}</code>
                  </p>
                  {step.asked && step.asked !== '{}' && (
                    <p style={{ margin: 0, fontSize: 12, color: color.tertiary, overflowWrap: 'anywhere' }}>{`It asked for: ${step.asked}`}</p>
                  )}
                </details>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </article>
  );
};

// ---- The page

export type AgentRunsViewProps = StopAllProps & {
  runs: Loadable<AgentRunList>;
  // Set while one run is open.
  open?: RunDetailProps;
  // Set after a run closes, so focus goes back to the list heading.
  backFocus?: boolean;
  onRefresh: () => void;
  onOpen: (runId: string) => void;
  onBack: () => void;
  now?: Date;
};

export const AgentRunsView = (props: AgentRunsViewProps) => (
  <div style={pageStyle}>
    <PageHeader title={AGENT_TEXT.pageTitle} subtitle={AGENT_TEXT.pageSubtitle} />
    <StopAllControl {...props} />
    {props.open ? (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div>
          <Button onClick={props.onBack}>
            <span aria-hidden="true">←</span> All runs
          </Button>
        </div>
        <RunDetailView {...props.open} takeFocus />
      </div>
    ) : (
      <section aria-labelledby="knitting-runs-title" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <h2
            id="knitting-runs-title"
            ref={props.backFocus ? focusNode : undefined}
            tabIndex={props.backFocus ? -1 : undefined}
            style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: '24px', flex: '1 1 auto' }}
          >
            Latest runs
          </h2>
          <Button small onClick={props.onRefresh} disabled={props.runs.kind === 'loading'}>
            Refresh
          </Button>
        </div>
        <RunList runs={props.runs} onRetry={props.onRefresh} onOpen={props.onOpen} now={props.now} />
      </section>
    )}
    <div>
      <Small>{AGENT_TEXT.cannot}</Small>
      <Small>{AGENT_TEXT.limits}</Small>
    </div>
  </div>
);
