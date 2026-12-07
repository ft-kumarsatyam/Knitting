import { useCallback, useEffect, useState } from 'react';
import { CoreApiClient } from 'twenty-client-sdk/core';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, getApplicationVariable, navigate } from 'twenty-sdk/front-component';

import { OverviewView } from 'src/components/overview-view';
import { parseSenderUrl, SENDER_URL_VARIABLE } from 'src/components/sender-url';
import { OVERVIEW_COMPONENT_ID } from 'src/constants/universal-identifiers';
import { fetchOverview, type OverviewData } from 'src/utils/fetch-overview';

const message = { padding: 16, fontSize: 13, color: 'var(--t-font-color-secondary, #666)' };

const Overview = () => {
  const [data, setData] = useState<OverviewData>();
  const [error, setError] = useState<string>();

  const load = useCallback(() => {
    setError(undefined);
    fetchOverview(new CoreApiClient()).then(setData, (reason) => setError(String(reason?.message ?? reason)));
  }, []);

  useEffect(load, [load]);

  if (error) {
    return (
      <div role="alert" style={message}>
        <p>Could not load the overview: {error}</p>
        <button type="button" onClick={load}>
          Try again
        </button>
      </div>
    );
  }

  if (!data) {
    return <p style={message}>Loading…</p>;
  }

  const senderUrl = parseSenderUrl(getApplicationVariable(SENDER_URL_VARIABLE));

  return (
    <OverviewView
      data={data}
      senderUrl={senderUrl.kind === 'ok' ? senderUrl.url : undefined}
      onOpen={(objectNamePlural) => navigate(AppPath.RecordIndexPage, { objectNamePlural })}
    />
  );
};

export default defineFrontComponent({
  universalIdentifier: OVERVIEW_COMPONENT_ID,
  name: 'knitting-overview',
  description: 'What needs attention, pipeline stages and record totals',
  component: Overview,
});
