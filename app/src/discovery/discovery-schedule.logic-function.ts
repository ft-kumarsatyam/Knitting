import { CoreApiClient } from 'twenty-client-sdk/core';
import { defineLogicFunction } from 'twenty-sdk/define';

import { createFetcher } from 'src/discovery/http/fetcher';
import { nodeTransport } from 'src/discovery/http/node-transport';
import { FETCH_BUDGET_MS, FUNCTION_TIMEOUT_SECONDS } from 'src/discovery/run';
import { runScheduledDiscovery } from 'src/discovery/schedule';

const handler = async () => {
  const startedAt = Date.now();

  return runScheduledDiscovery({
    client: new CoreApiClient() as any,
    fetcher: createFetcher({ transport: nodeTransport, deadline: startedAt + FETCH_BUDGET_MS }),
    now: () => new Date(),
    elapsedMs: () => Date.now() - startedAt,
  });
};

export default defineLogicFunction({
  universalIdentifier: '0e6e417c-3caa-4e5c-ace0-1c6c89f05783',
  name: 'discovery-schedule',
  description: 'Checks the discovery sources set to "Check automatically". Does nothing when none is. Cannot send.',
  timeoutSeconds: FUNCTION_TIMEOUT_SECONDS,
  cronTriggerSettings: { pattern: '*/30 * * * *' },
  handler,
});
