import { defineApplication, FieldType } from 'twenty-sdk/define';

import { DEFAULT_SENDER_URL, SENDER_URL_VARIABLE } from 'src/components/sender-url';
import { APPLICATION_ID, SENDER_URL_VARIABLE_ID } from 'src/constants/universal-identifiers';

export default defineApplication({
  universalIdentifier: APPLICATION_ID,
  displayName: 'Knitting',
  description: 'Job search CRM: candidate profile, jobs, contacts and outreach pipeline',
  applicationVariables: {
    [SENDER_URL_VARIABLE]: {
      universalIdentifier: SENDER_URL_VARIABLE_ID,
      label: 'Sender address',
      description:
        'Where the Knitting sender runs. Drafts link here for review and sending. Use 127.0.0.1, not localhost (CONTRACT.md section 8).',
      type: FieldType.TEXT,
      isSecret: false,
      value: DEFAULT_SENDER_URL,
    },
  },
});
