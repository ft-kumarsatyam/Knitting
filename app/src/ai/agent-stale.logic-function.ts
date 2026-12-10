import { CoreApiClient } from 'twenty-client-sdk/core';
import { defineLogicFunction } from 'twenty-sdk/define';

import { runScheduledProposalCleanup } from 'src/ai/agent/proposal';
import { runScheduledAgentCleanup } from 'src/ai/agent/lifecycle';

const log = (line: Record<string, unknown>) => console.log(JSON.stringify({ component: 'knitting-agent', ...line }));

// Closes a run that stopped reporting and a proposal whose check died or was never picked up.
// Each is closed on its own: a failure of one does not stop the other.
const handler = async () => {
  const client = new CoreApiClient() as any;
  const now = () => new Date();
  const failed = (what: string) => (error: unknown): { closed: number } => {
    log({ event: 'cleanup-failed', what, error: error instanceof Error ? error.message.slice(0, 200) : 'unknown' });

    return { closed: -1 };
  };
  const runs = await runScheduledAgentCleanup({ client, now, log }).catch(failed('runs'));
  const proposals = await runScheduledProposalCleanup({ client, now, log }).catch(failed('proposals'));

  return { ...runs, proposalsClosed: proposals.closed };
};

export default defineLogicFunction({
  universalIdentifier: '8b83b311-aff5-4e95-b1c8-2901a2f41364',
  name: 'agent-stale-cleanup',
  description: 'Closes an agent run that stopped reporting, as Failed, and a draft proposal whose check died. Spends nothing and starts nothing.',
  timeoutSeconds: 60,
  // Every ten minutes.
  cronTriggerSettings: { pattern: '*/10 * * * *' },
  handler,
});
