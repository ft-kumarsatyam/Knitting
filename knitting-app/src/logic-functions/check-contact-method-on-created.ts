import { defineLogicFunction } from 'twenty-sdk/define';

import { applyContactMethodCorrections } from 'src/utils/apply-contact-method-corrections';

export default defineLogicFunction({
  universalIdentifier: 'ad21cdfb-a73e-4bd1-8fc8-66b03f5321df',
  name: 'check-contact-method-on-created',
  description: 'Normalises addresses and withdraws VALID when no verification backs it',
  timeoutSeconds: 30,
  databaseEventTriggerSettings: { eventName: 'contactMethod.created' },
  handler: applyContactMethodCorrections,
});
