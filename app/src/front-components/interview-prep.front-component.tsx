import { useCallback, useEffect, useMemo, useState } from 'react';
import { CoreApiClient } from 'twenty-client-sdk/core';
import { RestApiClient } from 'twenty-client-sdk/rest';
import { defineFrontComponent } from 'twenty-sdk/define';
import { useRecordId } from 'twenty-sdk/front-component';

import { createAiApi } from 'src/ai/api';
import { INTERVIEW_COMPONENT_ID } from 'src/components/agent-ids';
import { describeAiStatus } from 'src/components/ai-screens';
import { InterviewView } from 'src/components/followups-view';
import { fetchBriefing } from 'src/components/interview-model';
import { ErrorMessage, SkeletonRows } from 'src/components/ui';

const message = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));

const InterviewPrep = () => {
  const recordId = useRecordId();
  const api = useMemo(() => createAiApi(new RestApiClient()), []);
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchBriefing>>>();
  const [ai, setAi] = useState<ReturnType<typeof describeAiStatus>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [loadError, setLoadError] = useState<string>();

  const load = useCallback(async () => {
    if (!recordId) return;

    try {
      setData(await fetchBriefing(new CoreApiClient(), recordId));
      setAi(describeAiStatus(await api.status()));
      setLoadError(undefined);
    } catch (reason) {
      setLoadError(message(reason));
    }
  }, [recordId, api]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!data) {
    return loadError ? (
      <ErrorMessage message={`Could not load the briefing: ${loadError}`} onRetry={() => void load()} />
    ) : (
      <SkeletonRows label="Loading the briefing" />
    );
  }

  const brief = async () => {
    setBusy(true);
    setError(undefined);

    try {
      await api.interviewBrief(recordId!);
    } catch (reason) {
      setError(message(reason));
    } finally {
      await load();
      setBusy(false);
    }
  };

  return (
    <InterviewView
      briefing={data.briefing}
      briefedAt={data.briefedAt}
      busy={busy}
      blocked={ai?.blocked}
      error={error}
      spend={ai?.warning ?? ai?.spend}
      onBrief={() => void brief()}
    />
  );
};

export default defineFrontComponent({
  universalIdentifier: INTERVIEW_COMPONENT_ID,
  name: 'knitting-interview-prep',
  description: 'An interview briefing from the research sources and approved facts',
  component: InterviewPrep,
});
