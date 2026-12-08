import { useCallback, useEffect, useState } from 'react';
import { CoreApiClient } from 'twenty-client-sdk/core';
import { AppPath, getApplicationVariable, navigate, openSidePanelPage, SidePanelPages } from 'twenty-sdk/front-component';

import { errorText } from 'src/components/discover-model';
import { describeOutcome, type OutcomeSnapshot } from 'src/components/outcome-model';
import { OutcomeError, OutcomeLoading, OutcomeMissing, OutcomeView } from 'src/components/outcome-view';
import { parseSenderUrl, SENDER_URL_VARIABLE } from 'src/components/sender-url';

// Picks up an outcome changed in the native field. Slower than the other draft widgets
// because the CRM limits requests per minute.
const REFRESH_MS = 15_000;

type State = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'loaded'; snapshot?: OutcomeSnapshot };

type OutcomeWidgetProps = {
  recordId: string | null;
  read: (client: CoreApiClient, recordId: string) => Promise<OutcomeSnapshot | undefined>;
  onEntryPage: boolean;
};

export const OutcomeWidget = ({ recordId, read, onEntryPage }: OutcomeWidgetProps) => {
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(() => {
    if (!recordId) {
      setState({ kind: 'loaded' });
      return;
    }

    read(new CoreApiClient(), recordId).then(
      (snapshot) => setState({ kind: 'loaded', snapshot }),
      (reason) => setState({ kind: 'error', message: errorText(reason) }),
    );
  }, [recordId, read]);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);

    return () => clearInterval(timer);
  }, [load]);

  if (state.kind === 'loading') return <OutcomeLoading />;
  if (state.kind === 'error') {
    return (
      <OutcomeError
        message={state.message}
        onRetry={() => {
          setState({ kind: 'loading' });
          load();
        }}
      />
    );
  }
  if (!state.snapshot) return <OutcomeMissing />;

  const model = describeOutcome(state.snapshot, parseSenderUrl(getApplicationVariable(SENDER_URL_VARIABLE)), onEntryPage);
  const entryId = model.entryId;

  return (
    <OutcomeView
      model={model}
      onOpenEntry={
        onEntryPage || !entryId
          ? undefined
          : () =>
              openSidePanelPage({ page: SidePanelPages.ViewRecord, objectNameSingular: 'campaignContact', recordId: entryId })
                .catch(() => navigate(AppPath.RecordShowPage, { objectNameSingular: 'campaignContact', objectRecordId: entryId }))
      }
    />
  );
};
