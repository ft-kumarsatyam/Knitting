import { CoreApiClient } from 'twenty-client-sdk/core';
import { defineLogicFunction } from 'twenty-sdk/define';

import { guardAiClient } from 'src/ai/crm';
import { markStaleFactCheck } from 'src/ai/fact-check-stale';

type DraftEvent = { recordId: string; properties?: { updatedFields?: string[] } };

const handler = async (event: DraftEvent) => {
  const updated = event.properties?.updatedFields;

  // The sender writes its status copy often; only a change of text matters here.
  if (updated && !updated.some((field) => field === 'subject' || field === 'body')) return { marked: false };

  return { marked: await markStaleFactCheck(guardAiClient(new CoreApiClient() as any), event.recordId) };
};

export default defineLogicFunction({
  universalIdentifier: '7c2f1d8a-4b3e-4a6f-9d15-8e0b2c6a41f7',
  name: 'fact-check-stale-on-updated',
  description: 'Marks a draft fact check as out of date when the draft text changes',
  timeoutSeconds: 30,
  databaseEventTriggerSettings: { eventName: 'outreachMessage.updated' },
  handler,
});
