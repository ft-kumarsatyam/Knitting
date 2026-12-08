import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CoreApiClient } from 'twenty-client-sdk/core';
import { defineFrontComponent } from 'twenty-sdk/define';
import { getApplicationVariable } from 'twenty-sdk/front-component';

import { AI_VARIABLES, readAiSettings } from 'src/ai/settings';
import { type AnalyticsData, fetchAnalytics, type PeriodKey } from 'src/components/analytics-model';
import { AnalyticsError, AnalyticsLoading, AnalyticsView } from 'src/components/analytics-view';
import { errorText } from 'src/components/discover-model';
import { ANALYTICS_COMPONENT_ID } from 'src/components/screen-ids';
import { parseSenderUrl, SENDER_URL_VARIABLE } from 'src/components/sender-url';
import { REVIEW_AND_SEND_TEXT } from 'src/components/review-and-send';

type State = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: AnalyticsData };

const Analytics = () => {
  const client = useMemo(() => new CoreApiClient(), []);
  const [periodKey, setPeriodKey] = useState<PeriodKey>('THIS_MONTH');
  const [state, setState] = useState<State>({ kind: 'loading' });
  // A slow answer for an earlier period must not replace the one asked for last.
  const latest = useRef(0);

  const load = useCallback(
    (key: PeriodKey) => {
      const request = ++latest.current;

      setState({ kind: 'loading' });
      fetchAnalytics(client, key, new Date()).then(
        (data) => request === latest.current && setState({ kind: 'ready', data }),
        (reason) => request === latest.current && setState({ kind: 'error', message: errorText(reason) }),
      );
    },
    [client],
  );

  useEffect(() => load('THIS_MONTH'), [load]);

  const choosePeriod = (key: PeriodKey) => {
    if (key === periodKey && state.kind !== 'error') return;
    setPeriodKey(key);
    load(key);
  };

  if (state.kind === 'loading') return <AnalyticsLoading periodKey={periodKey} onPeriod={choosePeriod} />;
  if (state.kind === 'error') {
    return <AnalyticsError message={state.message} onRetry={() => load(periodKey)} periodKey={periodKey} onPeriod={choosePeriod} />;
  }

  const senderUrl = parseSenderUrl(getApplicationVariable(SENDER_URL_VARIABLE));

  return (
    <AnalyticsView
      data={state.data}
      periodKey={periodKey}
      onPeriod={choosePeriod}
      senderUrl={senderUrl.kind === 'ok' ? senderUrl.url : undefined}
      senderUrlProblem={
        senderUrl.kind === 'missing'
          ? REVIEW_AND_SEND_TEXT.missingSenderUrl
          : senderUrl.kind === 'invalid'
            ? REVIEW_AND_SEND_TEXT.invalidSenderUrl(senderUrl.value)
            : undefined
      }
      aiSettings={readAiSettings({
        [AI_VARIABLES.softAlert]: getApplicationVariable(AI_VARIABLES.softAlert),
        [AI_VARIABLES.hardStop]: getApplicationVariable(AI_VARIABLES.hardStop),
      })}
    />
  );
};

export default defineFrontComponent({
  universalIdentifier: ANALYTICS_COMPONENT_ID,
  name: 'knitting-analytics',
  description: 'Measured counts: discovery to valid contact and source quality and replies and the sent copy and AI spend',
  component: Analytics,
});
