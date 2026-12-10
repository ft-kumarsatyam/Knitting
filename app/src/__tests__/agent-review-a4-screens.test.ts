// A4 review: what the owner reads on the agent screens. Rendered without a browser, so this shows
// the words and which buttons are there, not how the page looks or behaves in the CRM.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { type AgentRunResult } from 'src/ai/agent/loop';
import { type AgentRunSummary } from 'src/ai/agent/run-list';
import { type AgentRunView } from 'src/ai/api';
import { AGENT_TEXT, describeChain, describeRun, refreshFailed, runStatus } from 'src/components/agent-runs-model';
import { AgentRunsView, RunDetailView, type AgentRunsViewProps } from 'src/components/agent-runs-view';
import { AgentStartView, type AgentStartProps } from 'src/components/agent-start-view';

const noop = () => {};
const NOW = new Date('2026-12-08T06:10:00.000Z');
const OK_CHAIN = { ok: true, steps: 3 };

const summary = (more: Partial<AgentRunSummary> = {}): AgentRunSummary => ({
  id: 'run-1',
  name: 'Research: Northwind Labs',
  source: 'APP',
  state: 'RUNNING',
  companyId: 'company-1',
  companyName: 'Northwind Labs',
  stepCount: 2,
  maxSteps: 8,
  costUsd: 0.2,
  maxUsd: 2,
  startedAt: '2026-12-08T06:00:00.000Z',
  chain: OK_CHAIN,
  ...more,
});

const view = (run: Record<string, unknown> = {}): AgentRunView => ({
  run: { id: 'run-1', name: 'Research: Northwind Labs', goal: 'g', state: 'DONE', source: 'APP', stepCount: 1, maxSteps: 8, costUsd: 0.1, maxUsd: 2, note: 'Funding is unknown.', startedAt: '2026-12-08T06:00:00.000Z', ...run },
  steps: [],
  chain: { ok: true, steps: 1, head: 'x' },
});

const detailHtml = (run: Record<string, unknown>, more: { cancelling?: boolean; error?: string } = {}) =>
  renderToStaticMarkup(
    createElement(RunDetailView, {
      detail: { kind: 'ready', data: describeRun('run-1', view(run), NOW) },
      cancelling: false,
      onRetry: noop,
      onCancel: noop,
      ...more,
    }),
  );

const startProps = (more: Partial<AgentStartProps> = {}): AgentStartProps => ({
  data: { kind: 'ready', data: { stop: { stopped: false } } },
  allowDraft: false,
  busy: false,
  cancelling: false,
  onRetry: noop,
  onAllowDraft: noop,
  onStart: noop,
  onCancelLive: noop,
  ...more,
});

const result = (more: Partial<AgentRunResult> = {}): AgentRunResult => ({
  runId: 'run-1',
  state: 'DONE',
  note: 'All sources agree this is a unicorn.',
  stepCount: 3,
  costUsd: 0.4,
  steps: [],
  chain: { ok: true, steps: 3, head: 'h' },
  ...more,
});

describe('L3: the model closing text is never shown as the verified outcome', () => {
  it('a finished run shows it as "Claude\'s closing words (not checked):"', () => {
    const html = detailHtml({});

    expect(html).toContain('Claude&#x27;s closing words (not checked):');
    expect(html).not.toContain('How it ended');
    expect(html).toContain('Funding is unknown.');
  });

  it('a run that stopped, failed or was cancelled shows Knitting\'s own account as how it ended', () => {
    for (const state of ['STOPPED', 'FAILED', 'CANCELLED']) {
      const html = detailHtml({ state, note: 'Stopped: the step cap was reached.' });

      expect(html, state).toContain('How it ended');
      expect(html, state).not.toContain('closing words');
    }
  });

  it('the start screen puts the same label before the note of a finished run, and none before a failed one', () => {
    const done = renderToStaticMarkup(createElement(AgentStartView, startProps({ result: result() })));
    const failed = renderToStaticMarkup(createElement(AgentStartView, startProps({ result: result({ state: 'FAILED', note: 'Failed: the budget.' }) })));

    expect(done).toMatch(/Claude&#x27;s closing words \(not checked\):[^]*All sources agree/);
    expect(failed).not.toContain('closing words');
    expect(failed).toContain('Failed: the budget.');
  });
});

describe('L4: the tamper check does not claim more than it can show', () => {
  it('says no change was found, not that all steps are as written', () => {
    expect(describeChain({ ok: true, steps: 3 }).text).toBe('Tamper check passed: no change found in the 3 steps.');
    expect(describeChain({ ok: true, steps: 1 }).text).toBe('Tamper check passed: no change found in the 1 step.');
    expect(describeChain({ ok: true, steps: 3 }).text).not.toContain('as they were written');
  });
});

describe('L7: owner text', () => {
  it('does not say an agent saves one research note', () => {
    expect(AGENT_TEXT.can).toContain('save research notes');
    expect(AGENT_TEXT.can).not.toContain('one research note');
  });

  it('keeps the Cancel button after the page lost the answer of a run that may still be going', () => {
    const html = renderToStaticMarkup(
      createElement(AgentStartView, startProps({ busy: false, live: summary(), error: 'The run did not finish on this page: HTTP 504.' })),
    );

    expect(html).toContain('Cancel this run');
    expect(html).toContain('may still be going');
    // And a second run is not offered meanwhile.
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Running…/);
  });

  it('offers no Cancel for a run that is not going', () => {
    expect(renderToStaticMarkup(createElement(AgentStartView, startProps({ error: 'The run did not finish on this page: HTTP 504.' })))).not.toContain('Cancel this run');
  });

  it('a refresh that fails keeps the open run, its Cancel button and says it may still be going', () => {
    const ready = { kind: 'ready' as const, data: describeRun('run-1', view({ state: 'RUNNING', leaseUntil: '2026-12-08T06:12:00.000Z' }), NOW) };
    const kept = refreshFailed(ready, 'HTTP 502');
    const html = renderToStaticMarkup(createElement(RunDetailView, { detail: kept.detail, cancelling: false, error: kept.error, onRetry: noop, onCancel: noop }));

    expect(kept.detail).toBe(ready);
    expect(html).toContain('Cancel this run');
    expect(html).toContain('may still be going');
    expect(refreshFailed({ kind: 'loading' }, 'HTTP 502').detail).toEqual({ kind: 'error', message: 'HTTP 502' });
  });

  it('a RUNNING run past its lease is shown as "May have stopped", in the list and on the run', () => {
    const past = '2026-12-08T06:05:00.000Z';
    const list: AgentRunsViewProps = {
      stop: { kind: 'ready', data: { stopped: false } },
      busy: false,
      confirming: false,
      onRetry: noop,
      onStopAll: noop,
      onAskResume: noop,
      onConfirmResume: noop,
      onCancelResume: noop,
      runs: { kind: 'ready', data: { runs: [summary({ leaseUntil: past })], limit: 50 } },
      onRefresh: noop,
      onOpen: noop,
      onBack: noop,
      now: NOW,
    };
    const html = renderToStaticMarkup(createElement(AgentRunsView, list));

    expect(html).toContain('May have stopped');
    expect(html).toContain('may have stopped');
    expect(html).not.toContain('>Running<');
    expect(detailHtml({ state: 'RUNNING', leaseUntil: past })).toContain('May have stopped');
    expect(runStatus({ state: 'RUNNING', source: 'APP', leaseUntil: '2026-12-08T06:12:00.000Z' }, NOW).word).toBe('Running');
    expect(runStatus({ state: 'RUNNING', source: 'MCP' }, NOW).word).toBe('Running');
    expect(runStatus({ state: 'DONE', source: 'APP', leaseUntil: past }, NOW).word).toBe('Done');
  });
});

describe('L1: the owner can see that they asked to cancel', () => {
  it('a run that finished anyway says the cancel did not take effect', () => {
    const html = detailHtml({ state: 'DONE', cancelRequestedAt: '2026-12-08T06:05:00.000Z' });

    expect(html).toContain('You asked to cancel this run');
    expect(html).toContain('did not take effect');
  });

  it('a cancelled run says when', () => {
    expect(detailHtml({ state: 'CANCELLED', cancelRequestedAt: '2026-12-08T06:05:00.000Z', note: 'Cancelled by the owner.' })).toContain('You asked to cancel this run on');
  });

  it('a run never asked to cancel says nothing about it', () => {
    expect(detailHtml({})).not.toContain('asked to cancel');
  });
});
