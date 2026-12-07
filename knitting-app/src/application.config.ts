import { defineApplication } from 'twenty-sdk/define';

import { APPLICATION_ID } from 'src/constants/universal-identifiers';

export default defineApplication({
  universalIdentifier: APPLICATION_ID,
  displayName: 'Knitting',
  description: 'Job search CRM: candidate profile, jobs, contacts and outreach pipeline',
});
