import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RestApiClient } from 'twenty-client-sdk/rest';
import { defineFrontComponent } from 'twenty-sdk/define';
import { useRecordId } from 'twenty-sdk/front-component';

import { type AgentRunResult } from 'src/ai/agent/loop';
import { type AgentRunSummary } from 'src/ai/agent/run-list';
import { createAiApi } from 'src/ai/api';
import { AGENT_START_COMPONENT_ID } from 'src/components/agent-ids';
import { activeRunFor, cancelNotice, describeRun, latestRunFor, type RunDetail } from 'src/components/agent-runs-model';
import { type AgentStartData, AgentStartView } from 'src/components/agent-start-view';
import { describeAiStatus } from 'src/components/ai-screens';
import { errorText } from 'src/components/discover-model';
import { type Loadable } from 'src/components/discover-view';

// While a run is going, the page looks for its progress this often.
const POLL_MS = 5000;

const AgentStart = () => {
  const companyId = useRecordId();
  const api = useMemo(() => createAiApi(new RestApiClient()), []);
  const [data, setData] = useState<Loadable<AgentStartData>>({ kind: 'loading' });
  const [allowDraft, setAllowDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<AgentRunSummary>();
  const [cancelling, setCancelling] = useState(false);
  const [result, setResult] = useState<AgentRunResult>();
  const [finished, setFinished] = useState<Loadable<RunDetail>>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const startedAt = useRef<string>('');

  const load = useCallback(async () => {
    if (!companyId) return;

    try {
      const [status, stop, list] = await Promise.all([api.status(), api.agentStopAllStatus(), api.agentRunList()]);

      setData({ kind: 'ready', data: { stop, blocked: describeAiStatus(status).blocked, lastRun: latestRunFor(list.runs, companyId) } });
    } catch (reason) {
      setData({ kind: 'error', message: errorText(reason) });
    }
  }, [api, companyId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Follows the run this page started, so the owner sees its steps and can cancel it. It goes on
  // after the page lost the run's answer (an HTTP error), for as long as the run is still active.
  const following = busy || Boolean(live);

  useEffect(() => {
    if (!following || !companyId) return undefined;

    const timer = setInterval(() => {
      api.agentRunList().then(
        (list) => {
          const found = activeRunFor(list.runs, companyId);

          if (found && String(found.startedAt ?? '') >= startedAt.current) setLive(found);
          // The run is over and nobody is waiting for its answer: stop offering to cancel it.
          else if (!busy) {
            setLive(undefined);
            void load();
          }
        },
        // Following is a convenience; the run's own answer still arrives.
        () => undefined,
      );
    }, POLL_MS);

    return () => clearInterval(timer);
  }, [api, following, busy, companyId, load]);

  const loadFinished = (runId: string) => {
    setFinished({ kind: 'loading' });
    api.agentRun(runId).then(
      (view) => setFinished({ kind: 'ready', data: describeRun(runId, view) }),
      (reason) => setFinished({ kind: 'error', message: errorText(reason) }),
    );
  };

  const start = () => {
    if (!companyId) return;
    setBusy(true);
    setLive(undefined);
    setResult(undefined);
    setFinished(undefined);
    setError(undefined);
    setNotice(undefined);
    // A minute of slack for a clock that differs from the server's.
    startedAt.current = new Date(Date.now() - 60_000).toISOString();
    api
      .agentResearch({ companyId, allowDraft })
      .then(
        (run) => {
          setResult(run);
          setLive(undefined);
          loadFinished(run.runId);
        },
        (reason) => {
          setError(`The run did not finish on this page: ${errorText(reason)}. It may still be going on the server.`);

          // Look for it. If it is still active it keeps its Cancel button.
          api.agentRunList().then(
            (list) => {
              const found = activeRunFor(list.runs, companyId);

              setLive(found && String(found.startedAt ?? '') >= startedAt.current ? found : undefined);
            },
            () => undefined,
          );
        },
      )
      .finally(() => {
        setBusy(false);
        void load();
      });
  };

  const cancelLive = () => {
    if (!live) return;
    setCancelling(true);
    api
      .agentCancel(live.id)
      .then(
        (outcome) => setNotice(cancelNotice(outcome)),
        (reason) => setError(`Could not cancel: ${errorText(reason)}`),
      )
      .finally(() => setCancelling(false));
  };

  return (
    <AgentStartView
      data={data}
      allowDraft={allowDraft}
      busy={busy}
      live={live}
      cancelling={cancelling}
      result={result}
      notice={notice}
      finished={
        finished && result
          ? {
              detail: finished,
              cancelling: false,
              onRetry: () => loadFinished(result.runId),
              onCancel: () => undefined,
            }
          : undefined
      }
      error={error}
      onRetry={() => {
        setData({ kind: 'loading' });
        void load();
      }}
      onAllowDraft={setAllowDraft}
      onStart={start}
      onCancelLive={cancelLive}
    />
  );
};

export default defineFrontComponent({
  universalIdentifier: AGENT_START_COMPONENT_ID,
  name: 'knitting-agent-start',
  description: 'Starts an agent research run on a company and follows it. The agent can read and propose; it cannot approve or send.',
  component: AgentStart,
});
