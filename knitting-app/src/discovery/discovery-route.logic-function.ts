import { CoreApiClient } from 'twenty-client-sdk/core';
import { defineLogicFunction, type RoutePayload } from 'twenty-sdk/define';

import { DISCOVERY_ROUTE_FUNCTION_ID } from 'src/constants/universal-identifiers';
import { DISCOVERY_ROUTE_PATH } from 'src/discovery/api';
import { handleDiscoveryRequest } from 'src/discovery/handle-request';
import { createFetcher } from 'src/discovery/http/fetcher';
import { nodeTransport } from 'src/discovery/http/node-transport';
import { FETCH_BUDGET_MS, FUNCTION_TIMEOUT_SECONDS } from 'src/discovery/run';

const handler = async (event: RoutePayload) =>
  handleDiscoveryRequest(event, {
    client: new CoreApiClient() as any,
    // One time limit for everything this request fetches.
    fetcher: createFetcher({ transport: nodeTransport, deadline: Date.now() + FETCH_BUDGET_MS }),
    now: () => new Date(),
    settings: process.env,
  });

export default defineLogicFunction({
  universalIdentifier: DISCOVERY_ROUTE_FUNCTION_ID,
  name: 'discovery-route',
  description: 'Manual add, import preview, source runs and address checks for the signed-in owner',
  timeoutSeconds: FUNCTION_TIMEOUT_SECONDS,
  httpRouteTriggerSettings: { path: DISCOVERY_ROUTE_PATH, httpMethod: 'POST', isAuthRequired: true },
  handler,
});
