import { defineLogicFunction } from 'twenty-sdk/define';

import { applyContactMethodCorrections } from 'src/utils/apply-contact-method-corrections';

export default defineLogicFunction({
  universalIdentifier: '61ffe2bd-df44-49eb-b1e6-e300109357e4',
  name: 'check-contact-method-on-updated',
  description: 'Normalises addresses and withdraws VALID when no verification backs it',
  timeoutSeconds: 30,
  databaseEventTriggerSettings: { eventName: 'contactMethod.updated' },
  handler: applyContactMethodCorrections,
});
