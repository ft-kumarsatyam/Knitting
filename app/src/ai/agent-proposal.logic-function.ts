import { CoreApiClient } from 'twenty-client-sdk/core';
import { defineLogicFunction } from 'twenty-sdk/define';

import { handleProposalCreated } from 'src/ai/agent/proposal';
import { claudeClient } from 'src/ai/client';
import { readAiSettings } from 'src/ai/settings';

// Runs once for each agentProposal that is created. The record id is all it takes from the event:
// the text is read from the CRM, once, by processProposal.
const handler = async (event: { recordId?: string }) =>
  handleProposalCreated(event, {
    client: new CoreApiClient() as any,
    createAi: (apiKey) => claudeClient({ apiKey }),
    settings: readAiSettings(process.env),
    now: () => new Date(),
    log: (line) => console.log(JSON.stringify(line)),
  });

export default defineLogicFunction({
  universalIdentifier: 'f2b7b5bd-7470-46c7-89e0-1040456ff9f4',
  name: 'agent-proposal-on-created',
  description:
    'Checks a draft proposed over MCP with the app\'s own Claude key and budget, then makes an ordinary draft or says why not. Cannot approve or send.',
  // A fact check waits at most 60 seconds for Claude; the rest is reads and writes.
  timeoutSeconds: 120,
  // The platform's default is 3 retries for a database event. A check that may have been paid for is never run again by itself.
  retryLimit: 0,
  databaseEventTriggerSettings: { eventName: 'agentProposal.created' },
  handler,
});
