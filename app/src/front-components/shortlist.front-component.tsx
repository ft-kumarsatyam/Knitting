import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RestApiClient } from 'twenty-client-sdk/rest';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, navigate, openSidePanelPage, SidePanelPages } from 'twenty-sdk/front-component';

import { createAiApi } from 'src/ai/api';
import { type ShortlistRun } from 'src/ai/shortlist';
import { SHORTLIST_COMPONENT_ID } from 'src/components/agent-ids';
import { describeAiStatus } from 'src/components/ai-screens';
import { ShortlistView } from 'src/components/shortlist-view';
import { ErrorMessage, SkeletonRows } from 'src/components/ui';

const message = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));

type Loaded = { size: number; scheduled: boolean; run?: ShortlistRun; blocked?: string; spend: string };

const Shortlist = () => {
  const api = useMemo(() => createAiApi(new RestApiClient()), []);
  const [data, setData] = useState<Loaded>();
  const [count, setCount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [loadError, setLoadError] = useState<string>();
  const stopped = useRef(false);

  const load = useCallback(async () => {
    try {
      const [status, ai] = await Promise.all([api.shortlistStatus(), api.status()]);
      const { blocked, spend, warning } = describeAiStatus(ai);

      setData({
        size: status.size,
        scheduled: status.scheduled,
        run: status.run,
        blocked: blocked ?? status.problem ?? (ai.alert ? 'The spend alert is reached, so the shortlist does not run.' : undefined),
        spend: warning ?? spend,
      });
      setCount((current) => current || String(status.size));
      setLoadError(undefined);
    } catch (reason) {
      setLoadError(message(reason));
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!data) {
    return loadError ? (
      <ErrorMessage message={`Could not load the shortlist: ${loadError}`} onRetry={() => void load()} />
    ) : (
      <SkeletonRows label="Loading the shortlist" />
    );
  }

  // One request per step, so each finishes well inside the CRM's time limit.
  const work = async (first: () => Promise<ShortlistRun>) => {
    setBusy(true);
    setError(undefined);
    stopped.current = false;

    try {
      let run = await first();

      setData((current) => current && { ...current, run });
      while (run.state === 'RUNNING' && !stopped.current) {
        run = await api.shortlistStep(run.id);
        setData((current) => current && { ...current, run });
      }
    } catch (reason) {
      setError(message(reason));
    } finally {
      await load();
      setBusy(false);
    }
  };

  const stop = async () => {
    stopped.current = true;

    try {
      await api.shortlistStop(data.run!.id);
    } catch (reason) {
      setError(message(reason));
    }
    await load();
  };

  const openDraft = (recordId: string) => {
    openSidePanelPage({ page: SidePanelPages.ViewRecord, objectNameSingular: 'outreachMessage', recordId }).catch(() =>
      navigate(AppPath.RecordShowPage, { objectNameSingular: 'outreachMessage', objectRecordId: recordId }),
    );
  };

  return (
    <ShortlistView
      size={data.size}
      scheduled={data.scheduled}
      count={count}
      busy={busy}
      run={data.run}
      blocked={data.blocked}
      error={error}
      spend={data.spend}
      onCount={setCount}
      onStart={() => void work(() => api.shortlistStart(Number(count) || undefined))}
      onContinue={() => void work(() => api.shortlistStep(data.run!.id))}
      onStop={() => void stop()}
      onOpenDraft={openDraft}
    />
  );
};

export default defineFrontComponent({
  universalIdentifier: SHORTLIST_COMPONENT_ID,
  name: 'knitting-shortlist',
  description: 'Ranks new jobs and leaves a few researched drafts to review. Cannot approve or send.',
  component: Shortlist,
});
