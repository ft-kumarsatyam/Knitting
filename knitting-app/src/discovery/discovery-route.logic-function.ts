import { CoreApiClient } from 'twenty-client-sdk/core';
import { defineLogicFunction, type RoutePayload } from 'twenty-sdk/define';

import { DISCOVERY_ROUTE_FUNCTION_ID } from 'src/constants/universal-identifiers';
import { DISCOVERY_ROUTE_PATH } from 'src/discovery/api';
import { handleDiscoveryRequest } from 'src/discovery/handle-request';
import { createFetcher } from 'src/discovery/http/fetcher';
import { nodeTransport } from 'src/discovery/http/node-transport';

const handler = async (event: RoutePayload) =>
  handleDiscoveryRequest(event, {
    client: new CoreApiClient() as any,
    fetcher: createFetcher({ transport: nodeTransport }),
    now: () => new Date(),
    settings: process.env,
  });

export default defineLogicFunction({
  universalIdentifier: DISCOVERY_ROUTE_FUNCTION_ID,
  name: 'discovery-route',
  description: 'Manual add, import preview, source runs and address checks for the signed-in owner',
  timeoutSeconds: 300,
  httpRouteTriggerSettings: { path: DISCOVERY_ROUTE_PATH, httpMethod: 'POST', isAuthRequired: true },
  handler,
});
