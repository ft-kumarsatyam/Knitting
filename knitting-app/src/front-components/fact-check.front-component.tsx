import { useCallback, useEffect, useMemo, useState } from 'react';
import { CoreApiClient } from 'twenty-client-sdk/core';
import { RestApiClient } from 'twenty-client-sdk/rest';
import { defineFrontComponent } from 'twenty-sdk/define';
import { useRecordId } from 'twenty-sdk/front-component';

import { createAiApi } from 'src/ai/api';
import { FACT_CHECK_COMPONENT_ID } from 'src/components/agent-ids';
import { describeAiStatus } from 'src/components/ai-screens';
import { describeFactCheck, type FactCheckDraft, FactCheckView, fetchFactCheckDraft } from 'src/components/fact-check-view';
import { ErrorMessage, Note, SkeletonRows } from 'src/components/ui';

// Notices an edit saved in the editor. Slower than the editor because the CRM limits requests.
const REFRESH_MS = 15_000;

const message = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));

const FactCheck = () => {
  const recordId = useRecordId();
  const api = useMemo(() => createAiApi(new RestApiClient()), []);
  const [draft, setDraft] = useState<FactCheckDraft | null>();
  const [loadError, setLoadError] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState<ReturnType<typeof describeAiStatus>>();

  const load = useCallback(async () => {
    if (!recordId) return;

    try {
      setDraft((await fetchFactCheckDraft(new CoreApiClient(), recordId)) ?? null);
      setLoadError(undefined);
    } catch (reason) {
      setLoadError(message(reason));
    }
  }, [recordId]);

  const loadStatus = useCallback(() => {
    api.status().then(
      (status) => setAi(describeAiStatus(status)),
      () => setAi(undefined),
    );
  }, [api]);

  useEffect(() => {
    void load();
    loadStatus();
    const timer = setInterval(() => void load(), REFRESH_MS);

    return () => clearInterval(timer);
  }, [load, loadStatus]);

  if (draft === undefined) {
    return loadError ? (
      <ErrorMessage message={`Could not load the fact check: ${loadError}`} onRetry={() => void load()} />
    ) : (
      <SkeletonRows rows={2} label="Loading the fact check" />
    );
  }
  if (draft === null || !recordId) return <Note>This draft was not found. It may have been deleted.</Note>;

  const check = async () => {
    setBusy(true);
    setError(undefined);

    try {
      await api.checkFacts(recordId);
    } catch (reason) {
      setError(message(reason));
    } finally {
      // A failed check is recorded on the draft too, so read it either way.
      await load();
      loadStatus();
      setBusy(false);
    }
  };

  return (
    <FactCheckView
      model={describeFactCheck(draft)}
      busy={busy}
      blocked={ai?.blocked}
      error={error}
      spend={ai?.warning ?? ai?.spend}
      onCheck={() => void check()}
    />
  );
};

export default defineFrontComponent({
  universalIdentifier: FACT_CHECK_COMPONENT_ID,
  name: 'knitting-fact-check',
  description: 'Checks a draft against the approved facts and sources and lists unbacked sentences. Cannot approve or send.',
  component: FactCheck,
});
