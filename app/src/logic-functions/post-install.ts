import { CoreApiClient } from 'twenty-client-sdk/core';
import { definePostInstallLogicFunction } from 'twenty-sdk/define';

import { seedCandidate } from 'src/seed/seed-candidate';
import { seedSourceRules } from 'src/seed/seed-source-rules';

const handler = async () => {
  const client = new CoreApiClient();
  // One failing seed must not skip the other. Without its rule a source simply stays off.
  const sourceRules = await seedSourceRules(client).catch(() => ({ added: [], failed: true }));

  return { sourceRules, candidate: await seedCandidate(client) };
};

export default definePostInstallLogicFunction({
  universalIdentifier: 'e15efc69-a22d-4774-a06b-18f715f34b01',
  name: 'seed-candidate-profile',
  description: 'Creates the candidate profile on first install, and the source approvals that are missing',
  timeoutSeconds: 120,
  shouldRunSynchronously: true,
  // A retried first install counts as an upgrade; both seeds skip what is already there.
  shouldRunOnVersionUpgrade: true,
  handler,
});
