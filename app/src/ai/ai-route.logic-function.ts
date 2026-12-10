import { CoreApiClient } from 'twenty-client-sdk/core';
import { defineLogicFunction, type RoutePayload } from 'twenty-sdk/define';

import { claudeAgentClient } from 'src/ai/agent/agent-client';
import { AI_ROUTE_PATH } from 'src/ai/api';
import { claudeClient } from 'src/ai/client';
import { handleAiRequest } from 'src/ai/handle-request';
import { AI_ROUTE_FUNCTION_ID } from 'src/constants/universal-identifiers';

const handler = async (event: RoutePayload) =>
  handleAiRequest(event, {
    client: new CoreApiClient() as any,
    createAi: (apiKey) => claudeClient({ apiKey }),
    createAgentAi: (apiKey) => claudeAgentClient({ apiKey }),
    now: () => new Date(),
    settings: process.env,
  });

export default defineLogicFunction({
  universalIdentifier: AI_ROUTE_FUNCTION_ID,
  name: 'ai-route',
  description: 'Company research, lead score and draft writing for the signed-in owner. Cannot approve or send.',
  // Longer than the request to Claude, so its outcome is still recorded.
  timeoutSeconds: 200,
  httpRouteTriggerSettings: { path: AI_ROUTE_PATH, httpMethod: 'POST', isAuthRequired: true },
  handler,
});
