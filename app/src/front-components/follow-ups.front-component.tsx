import { useCallback, useEffect, useMemo, useState } from 'react';
import { RestApiClient } from 'twenty-client-sdk/rest';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, navigate, openSidePanelPage, SidePanelPages } from 'twenty-sdk/front-component';

import { createAiApi } from 'src/ai/api';
import { type QuietThread } from 'src/ai/followup';
import { FOLLOW_UPS_COMPONENT_ID } from 'src/components/agent-ids';
import { describeAiStatus } from 'src/components/ai-screens';
import { FollowUpsView } from 'src/components/followups-view';
import { ErrorMessage, SkeletonRows } from 'src/components/ui';

const message = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));

const FollowUps = () => {
  const api = useMemo(() => createAiApi(new RestApiClient()), []);
  const [threads, setThreads] = useState<QuietThread[]>();
  const [ai, setAi] = useState<ReturnType<typeof describeAiStatus>>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [loadError, setLoadError] = useState<string>();

  const load = useCallback(async () => {
    try {
      const [found, status] = await Promise.all([api.quietThreads(), api.status()]);

      setThreads(found);
      setAi(describeAiStatus(status));
      setLoadError(undefined);
    } catch (reason) {
      setLoadError(message(reason));
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!threads) {
    return loadError ? (
      <ErrorMessage message={`Could not load follow-ups: ${loadError}`} onRetry={() => void load()} />
    ) : (
      <SkeletonRows label="Loading follow-ups" />
    );
  }

  const openDraft = (recordId: string) => {
    openSidePanelPage({ page: SidePanelPages.ViewRecord, objectNameSingular: 'outreachMessage', recordId }).catch(() =>
      navigate(AppPath.RecordShowPage, { objectNameSingular: 'outreachMessage', objectRecordId: recordId }),
    );
  };

  const draft = async (contactMethodId: string) => {
    setBusy(contactMethodId);
    setError(undefined);

    try {
      openDraft((await api.followUp(contactMethodId)).draftId);
    } catch (reason) {
      setError(message(reason));
    } finally {
      await load();
      setBusy(undefined);
    }
  };

  return (
    <FollowUpsView
      threads={threads}
      busy={busy}
      blocked={ai?.blocked}
      error={error}
      spend={ai?.warning ?? ai?.spend}
      onDraft={(id) => void draft(id)}
      onOpenDraft={openDraft}
    />
  );
};

export default defineFrontComponent({
  universalIdentifier: FOLLOW_UPS_COMPONENT_ID,
  name: 'knitting-follow-ups',
  description: 'Lists quiet threads and drafts a follow-up on request. Cannot approve or send.',
  component: FollowUps,
});
