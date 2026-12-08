import { useCallback, useEffect, useState } from 'react';
import { CoreApiClient } from 'twenty-client-sdk/core';
import { defineFrontComponent } from 'twenty-sdk/define';
import { getApplicationVariable, useRecordId } from 'twenty-sdk/front-component';

import { describeDraft, type DraftRecord, fetchDraft } from 'src/components/review-and-send';
import {
  ReviewAndSendError,
  ReviewAndSendLoading,
  ReviewAndSendMessage,
  ReviewAndSendView,
} from 'src/components/review-and-send-view';
import { parseSenderUrl, SENDER_URL_VARIABLE } from 'src/components/sender-url';
import { REVIEW_AND_SEND_COMPONENT_ID } from 'src/constants/universal-identifiers';

// Subject and body are edited in the fields widget next to this one, and the sender writes its status back.
const REFRESH_MS = 10_000;

type State = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'loaded'; draft?: DraftRecord };

const ReviewAndSend = () => {
  const recordId = useRecordId();
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(() => {
    if (!recordId) {
      setState({ kind: 'loaded' });
      return;
    }

    fetchDraft(new CoreApiClient(), recordId).then(
      (draft) => setState({ kind: 'loaded', draft }),
      (reason) => setState({ kind: 'error', message: String(reason?.message ?? reason) }),
    );
  }, [recordId]);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);

    return () => clearInterval(timer);
  }, [load]);

  if (state.kind === 'loading') {
    return <ReviewAndSendLoading />;
  }

  if (state.kind === 'error') {
    return (
      <ReviewAndSendError
        message={state.message}
        onRetry={() => {
          setState({ kind: 'loading' });
          load();
        }}
      />
    );
  }

  if (!state.draft) {
    return (
      <ReviewAndSendMessage>
        <p style={{ margin: 0 }}>This draft was not found. It may have been deleted.</p>
      </ReviewAndSendMessage>
    );
  }

  return <ReviewAndSendView model={describeDraft(state.draft, parseSenderUrl(getApplicationVariable(SENDER_URL_VARIABLE)))} />;
};

export default defineFrontComponent({
  universalIdentifier: REVIEW_AND_SEND_COMPONENT_ID,
  name: 'knitting-review-and-send',
  description: 'Sender status copy for a draft and the link to review and send it in the Knitting sender',
  component: ReviewAndSend,
});
