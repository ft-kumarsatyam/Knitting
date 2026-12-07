import { defineApplication, FieldType } from 'twenty-sdk/define';

import { DEFAULT_SENDER_URL, SENDER_URL_VARIABLE } from 'src/components/sender-url';
import { APPLICATION_ID, CHECKER_VARIABLE_IDS, SENDER_URL_VARIABLE_ID } from 'src/constants/universal-identifiers';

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
    // Optional address checkers (src/contacts/providers). Empty means not used.
    REACHER_URL: {
      universalIdentifier: CHECKER_VARIABLE_IDS.reacherUrl,
      label: 'Reacher address',
      description: 'Your own Reacher server, as the CRM container reaches it. Leave empty if you have none.',
      type: FieldType.TEXT,
      isSecret: false,
      value: '',
    },
    REACHER_SECRET: {
      universalIdentifier: CHECKER_VARIABLE_IDS.reacherSecret,
      label: 'Reacher secret',
      description: 'Only if your Reacher server asks for one.',
      type: FieldType.TEXT,
      isSecret: true,
    },
    HUNTER_API_KEY: {
      universalIdentifier: CHECKER_VARIABLE_IDS.hunterApiKey,
      label: 'Hunter API key',
      description: 'Each address check uses your Hunter allowance. Leave empty to not use Hunter.',
      type: FieldType.TEXT,
      isSecret: true,
    },
  },
});
