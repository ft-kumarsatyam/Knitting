import { CoreApiClient } from 'twenty-client-sdk/core';
import { defineLogicFunction } from 'twenty-sdk/define';

import { claudeClient } from 'src/ai/client';
import { runScheduledShortlist } from 'src/ai/shortlist';

const handler = async () => {
  const startedAt = Date.now();

  return runScheduledShortlist(
    {
      client: new CoreApiClient() as any,
      createAi: (apiKey) => claudeClient({ apiKey }),
      now: () => new Date(),
      settings: process.env,
    },
    () => Date.now() - startedAt,
  );
};

export default defineLogicFunction({
  universalIdentifier: '43f6cd43-6538-40f7-9c5e-56e5fe66c1fb',
  name: 'shortlist-schedule',
  description: 'The morning shortlist. Does nothing unless its schedule setting is on. Cannot approve or send.',
  timeoutSeconds: 600,
  // Every ten minutes from 06:30 to 09:20 in India (the timer counts in UTC).
  cronTriggerSettings: { pattern: '*/10 1-3 * * *' },
  handler,
});
