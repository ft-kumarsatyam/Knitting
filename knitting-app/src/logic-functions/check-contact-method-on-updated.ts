import { defineLogicFunction } from 'twenty-sdk/define';

import { applyContactMethodCorrections } from 'src/utils/apply-contact-method-corrections';

export default defineLogicFunction({
  universalIdentifier: '61ffe2bd-df44-49eb-b1e6-e300109357e4',
  name: 'check-contact-method-on-updated',
  description: 'Normalises addresses, and withdraws a verification that is unbacked or was for another address',
  timeoutSeconds: 30,
  databaseEventTriggerSettings: { eventName: 'contactMethod.updated' },
  handler: applyContactMethodCorrections,
});
