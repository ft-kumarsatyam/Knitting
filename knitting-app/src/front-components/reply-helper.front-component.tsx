import { useEffect, useMemo, useState } from 'react';
import { CoreApiClient } from 'twenty-client-sdk/core';
import { RestApiClient } from 'twenty-client-sdk/rest';
import { defineFrontComponent } from 'twenty-sdk/define';
import {
  AppPath,
  getApplicationVariable,
  navigate,
  openSidePanelPage,
  SidePanelPages,
  useRecordId,
} from 'twenty-sdk/front-component';

import { createAiApi } from 'src/ai/api';
import { type ReplyResult } from 'src/ai/reply';
import { REPLY_COMPONENT_ID } from 'src/components/agent-ids';
import { describeAiStatus } from 'src/components/ai-screens';
import { fetchFactCheckDraft } from 'src/components/fact-check-view';
import { suppressionListUrl } from 'src/components/outcome-model';
import { ReplyView } from 'src/components/reply-view';
import { parseSenderUrl, SENDER_URL_VARIABLE } from 'src/components/sender-url';
import { ErrorMessage, SkeletonRows } from 'src/components/ui';

const message = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));

const ReplyHelper = () => {
  const recordId = useRecordId();
  const api = useMemo(() => createAiApi(new RestApiClient()), []);
  const [sent, setSent] = useState<boolean>();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ReplyResult>();
  const [error, setError] = useState<string>();
  const [loadError, setLoadError] = useState<string>();
  const [blocked, setBlocked] = useState<string>();

  useEffect(() => {
    if (!recordId) return;

    fetchFactCheckDraft(new CoreApiClient(), recordId).then(
      (draft) => setSent(Boolean(draft && (draft.sentAt || ['SENT', 'REPLIED', 'BOUNCED'].includes(draft.senderStatus)))),
      (reason) => setLoadError(message(reason)),
    );
    api.status().then(
      (status) => setBlocked(describeAiStatus(status).blocked),
      () => setBlocked(undefined),
    );
  }, [recordId, api]);

  if (sent === undefined) {
    return loadError ? (
      <ErrorMessage message={`Could not load the reply helper: ${loadError}`} />
    ) : (
      <SkeletonRows rows={2} label="Loading the reply helper" />
    );
  }

  const read = async () => {
    setBusy(true);
    setError(undefined);
    setResult(undefined);

    try {
      setResult(await api.assessReply(recordId!, text));
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  };

  const senderUrl = parseSenderUrl(getApplicationVariable(SENDER_URL_VARIABLE));
  const entryId = result?.entryId;

  return (
    <ReplyView
      sent={sent}
      text={text}
      busy={busy}
      result={result}
      blocked={blocked}
      error={error}
      suppressionLink={senderUrl.kind === 'ok' ? suppressionListUrl(senderUrl.url) : undefined}
      onText={setText}
      onRead={() => void read()}
      onOpenEntry={
        entryId
          ? () =>
              openSidePanelPage({ page: SidePanelPages.ViewRecord, objectNameSingular: 'campaignContact', recordId: entryId })
                .catch(() => navigate(AppPath.RecordShowPage, { objectNameSingular: 'campaignContact', objectRecordId: entryId }))
          : undefined
      }
    />
  );
};

export default defineFrontComponent({
  universalIdentifier: REPLY_COMPONENT_ID,
  name: 'knitting-reply-helper',
  description: 'Suggests the outcome of a pasted reply and drafts an answer. Records nothing and cannot send.',
  component: ReplyHelper,
});
