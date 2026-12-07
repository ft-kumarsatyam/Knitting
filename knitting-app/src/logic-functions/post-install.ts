import { CoreApiClient } from 'twenty-client-sdk/core';
import { definePostInstallLogicFunction } from 'twenty-sdk/define';

import { seedCandidate } from 'src/seed/seed-candidate';

const handler = async () => seedCandidate(new CoreApiClient());

export default definePostInstallLogicFunction({
  universalIdentifier: 'e15efc69-a22d-4774-a06b-18f715f34b01',
  name: 'seed-candidate-profile',
  description: 'Creates an editable candidate profile and skill list on first install',
  timeoutSeconds: 120,
  shouldRunSynchronously: true,
  // A retried first install counts as an upgrade; the seed skips itself once a profile exists.
  shouldRunOnVersionUpgrade: true,
  handler,
});
