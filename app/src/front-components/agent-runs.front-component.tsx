import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RestApiClient } from 'twenty-client-sdk/rest';
import { defineFrontComponent } from 'twenty-sdk/define';

import { type AgentRunList } from 'src/ai/agent/run-list';
import { type StopAllState } from 'src/ai/agent/control';
import { createAiApi } from 'src/ai/api';
import { AGENT_RUNS_COMPONENT_ID } from 'src/components/agent-ids';
import { cancelNotice, describeRun, isActive, refreshFailed, type RunDetail } from 'src/components/agent-runs-model';
import { AgentRunsView } from 'src/components/agent-runs-view';
import { errorText } from 'src/components/discover-model';
import { type Loadable } from 'src/components/discover-view';

// While anything is going, the page looks again this often.
const POLL_MS = 5000;

const AgentRuns = () => {
  const api = useMemo(() => createAiApi(new RestApiClient()), []);
  const [stop, setStop] = useState<Loadable<StopAllState>>({ kind: 'loading' });
  const [stopBusy, setStopBusy] = useState(false);
  const [stopError, setStopError] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const [returnFocus, setReturnFocus] = useState(false);
  const [runs, setRuns] = useState<Loadable<AgentRunList>>({ kind: 'loading' });
  const [openId, setOpenId] = useState<string>();
  const [detail, setDetail] = useState<Loadable<RunDetail>>({ kind: 'loading' });
  const [cancelling, setCancelling] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const [backFocus, setBackFocus] = useState(false);

  const loadStop = useCallback(
    () =>
      api.agentStopAllStatus().then(
        (data) => setStop({ kind: 'ready', data }),
        (reason) => setStop({ kind: 'error', message: errorText(reason) }),
      ),
    [api],
  );

  // A refresh keeps what is shown and only replaces it when the answer comes.
  const loadRuns = useCallback(
    () =>
      api.agentRunList().then(
        (data) => setRuns({ kind: 'ready', data }),
        (reason) => setRuns({ kind: 'error', message: errorText(reason) }),
      ),
    [api],
  );

  // Kept in a ref so a failed refresh can keep what is on the screen, Cancel included.
  const shown = useRef<Loadable<RunDetail>>(detail);

  shown.current = detail;

  const loadDetail = useCallback(
    (runId: string) =>
      api.agentRun(runId).then(
        (view) => {
          setDetail({ kind: 'ready', data: describeRun(runId, view) });
          // A message about a failed refresh goes when a refresh works; any other message stays.
          setActionError((current) => (current?.startsWith('Could not refresh') ? undefined : current));
        },
        (reason) => {
          const kept = refreshFailed(shown.current, errorText(reason));

          setDetail(kept.detail);
          if (kept.error) setActionError(kept.error);
        },
      ),
    [api],
  );

  useEffect(() => {
    void loadStop();
    void loadRuns();
  }, [loadStop, loadRuns]);

  const active = openId
    ? detail.kind === 'ready' && detail.data.active
    : runs.kind === 'ready' && runs.data.runs.some((run) => isActive(run.state));

  useEffect(() => {
    if (!active) return undefined;

    const timer = setInterval(() => void (openId ? loadDetail(openId) : loadRuns()), POLL_MS);

    return () => clearInterval(timer);
  }, [active, openId, loadDetail, loadRuns]);

  const setStopped = (stopped: boolean) => {
    setStopBusy(true);
    setStopError(undefined);
    api
      .agentStopAllSet(stopped)
      .then(
        (data) => {
          setStop({ kind: 'ready', data });
          setConfirming(false);
          // The button that was pressed is replaced by the other one; focus goes there.
          setReturnFocus(true);
        },
        (reason) => setStopError(`Could not change the setting: ${errorText(reason)}`),
      )
      .finally(() => setStopBusy(false));
  };

  const open = (runId: string) => {
    setOpenId(runId);
    setBackFocus(false);
    setNotice(undefined);
    setActionError(undefined);
    setDetail({ kind: 'loading' });
    void loadDetail(runId);
  };

  const cancel = () => {
    if (!openId) return;
    setCancelling(true);
    setNotice(undefined);
    setActionError(undefined);
    api
      .agentCancel(openId)
      .then(
        (result) => {
          setNotice(cancelNotice(result));

          return loadDetail(openId);
        },
        (reason) => setActionError(`Could not cancel: ${errorText(reason)}`),
      )
      .finally(() => setCancelling(false));
  };

  return (
    <AgentRunsView
      stop={stop}
      busy={stopBusy}
      confirming={confirming}
      error={stopError}
      returnFocus={returnFocus}
      onRetry={() => {
        setStop({ kind: 'loading' });
        void loadStop();
      }}
      onStopAll={() => setStopped(true)}
      onAskResume={() => {
        setStopError(undefined);
        setConfirming(true);
      }}
      onConfirmResume={() => setStopped(false)}
      onCancelResume={() => {
        setConfirming(false);
        setReturnFocus(true);
      }}
      runs={runs}
      open={
        openId
          ? {
              detail,
              cancelling,
              notice,
              error: actionError,
              onRetry: () => {
                setDetail({ kind: 'loading' });
                void loadDetail(openId);
              },
              onCancel: cancel,
            }
          : undefined
      }
      backFocus={backFocus}
      onRefresh={() => {
        setRuns({ kind: 'loading' });
        void loadRuns();
      }}
      onOpen={open}
      onBack={() => {
        setOpenId(undefined);
        setBackFocus(true);
        void loadRuns();
      }}
    />
  );
};

export default defineFrontComponent({
  universalIdentifier: AGENT_RUNS_COMPONENT_ID,
  name: 'knitting-agent-runs',
  description: 'Agent runs, their steps and tamper check, cancel, and Stop all agents. Cannot approve or send.',
  component: AgentRuns,
});
