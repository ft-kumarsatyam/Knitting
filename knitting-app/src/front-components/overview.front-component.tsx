import { useCallback, useEffect, useMemo, useState } from 'react';
import { CoreApiClient } from 'twenty-client-sdk/core';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, getApplicationVariable, navigate, openSidePanelPage, SidePanelPages } from 'twenty-sdk/front-component';

import { errorText } from 'src/components/discover-model';
import { fetchOverviewExtras } from 'src/components/overview-extras';
import { OverviewError, type OverviewExtrasState, OverviewLoading, OverviewView } from 'src/components/overview-view';
import { parseSenderUrl, SENDER_URL_VARIABLE } from 'src/components/sender-url';
import { OVERVIEW_COMPONENT_ID } from 'src/constants/universal-identifiers';
import { fetchOverview, type ListFilter, type OverviewData } from 'src/utils/fetch-overview';

const Overview = () => {
  const client = useMemo(() => new CoreApiClient(), []);
  const [data, setData] = useState<OverviewData>();
  const [error, setError] = useState<string>();
  const [extras, setExtras] = useState<OverviewExtrasState>({ kind: 'loading' });

  const loadExtras = useCallback(() => {
    setExtras({ kind: 'loading' });
    fetchOverviewExtras(client, new Date()).then(
      (value) => setExtras({ kind: 'ready', data: value }),
      (reason) => setExtras({ kind: 'error', message: errorText(reason) }),
    );
  }, [client]);

  const load = useCallback(() => {
    setError(undefined);
    setData(undefined);
    fetchOverview(client).then(setData, (reason) => setError(errorText(reason)));
    loadExtras();
  }, [client, loadExtras]);

  useEffect(load, [load]);

  if (error) {
    return <OverviewError message={error} onRetry={load} />;
  }

  if (!data) {
    return <OverviewLoading />;
  }

  const senderUrl = parseSenderUrl(getApplicationVariable(SENDER_URL_VARIABLE));
  const openList = (objectNamePlural: string, listFilter?: ListFilter) =>
    navigate(AppPath.RecordIndexPage, { objectNamePlural }, listFilter);

  return (
    <OverviewView
      data={data}
      senderUrl={senderUrl.kind === 'ok' ? senderUrl.url : undefined}
      onOpen={openList}
      extras={extras}
      onRetryExtras={loadExtras}
      onOpenRun={(run) =>
        openSidePanelPage({ page: SidePanelPages.ViewRecord, objectNameSingular: 'discoveryRun', recordId: run.id }).catch(() =>
          openList('discoveryRuns'),
        )
      }
    />
  );
};

export default defineFrontComponent({
  universalIdentifier: OVERVIEW_COMPONENT_ID,
  name: 'knitting-overview',
  description: 'What needs attention, pipeline stages, record totals and the latest discovery runs',
  component: Overview,
});
