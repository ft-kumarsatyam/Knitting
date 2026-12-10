import { defineApplication, FieldType } from 'twenty-sdk/define';

import { AI_VARIABLES, DEFAULT_HARD_STOP_USD, DEFAULT_SOFT_ALERT_USD } from 'src/ai/settings';
import { DEFAULT_MAX_CONCURRENT, MAX_CONCURRENT_VARIABLE } from 'src/ai/agent/settings';
import { DEFAULT_SHORTLIST_SIZE, SHORTLIST_VARIABLES } from 'src/ai/shortlist-settings';
import { DEFAULT_SENDER_URL, SENDER_URL_VARIABLE } from 'src/components/sender-url';
import {
  AI_VARIABLE_IDS,
  APPLICATION_ID,
  CHECKER_VARIABLE_IDS,
  SENDER_URL_VARIABLE_ID,
} from 'src/constants/universal-identifiers';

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
    // AI research and drafting (src/ai). Without a key everything else works and nothing is spent.
    [AI_VARIABLES.apiKey]: {
      universalIdentifier: AI_VARIABLE_IDS.claudeApiKey,
      label: 'Claude API key',
      description:
        'For research and drafts. Check the credit in the Anthropic Console first and leave auto-reload off. Leave empty to not use Claude.',
      type: FieldType.TEXT,
      isSecret: true,
    },
    [AI_VARIABLES.softAlert]: {
      universalIdentifier: AI_VARIABLE_IDS.softAlertUsd,
      label: 'AI spend alert (USD per month)',
      description: 'Screens warn once the estimated spend this month reaches this.',
      type: FieldType.TEXT,
      isSecret: false,
      value: String(DEFAULT_SOFT_ALERT_USD),
    },
    [AI_VARIABLES.hardStop]: {
      universalIdentifier: AI_VARIABLE_IDS.hardStopUsd,
      label: 'AI spend stop (USD per month)',
      description: 'No new AI task starts if it could take the estimated spend this month past this.',
      type: FieldType.TEXT,
      isSecret: false,
      value: String(DEFAULT_HARD_STOP_USD),
    },
    [MAX_CONCURRENT_VARIABLE]: {
      universalIdentifier: '66a60664-2d27-4bcc-8718-55dd97a64d43',
      label: 'Agent runs at once (1 to 5)',
      description: 'The most agent runs that may be active at the same time. Only one run per company is ever allowed.',
      type: FieldType.TEXT,
      isSecret: false,
      value: String(DEFAULT_MAX_CONCURRENT),
    },
    [SHORTLIST_VARIABLES.size]: {
      universalIdentifier: '0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c09',
      label: 'Shortlist size (1 to 10)',
      description: 'The most drafts one morning shortlist may leave for review.',
      type: FieldType.TEXT,
      isSecret: false,
      value: String(DEFAULT_SHORTLIST_SIZE),
    },
    [SHORTLIST_VARIABLES.schedule]: {
      universalIdentifier: '0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c10',
      label: 'Shortlist schedule (on or off)',
      description: 'Write on to run the shortlist each morning without asking. It spends AI credit and only ever leaves drafts.',
      type: FieldType.TEXT,
      isSecret: false,
      value: 'off',
    },
  },
});
