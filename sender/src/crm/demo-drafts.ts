// Sample drafts for the local demo (`npm run demo:seed` writes them to the fake CRM file).
// Neutral example data only.
import { randomUUID } from 'node:crypto';

import type { CrmDraft } from './types.ts';

type Contact = Pick<
  NonNullable<CrmDraft['contactMethod']>,
  'verificationState' | 'source' | 'verificationProvider' | 'verifiedAt' | 'verifiedAddress'
>;

const draft = (to: string, name: string, subject: string, body: string, contact: Contact): CrmDraft => ({
  id: randomUUID(),
  subject,
  body,
  draftVersion: 1,
  contactMethod: { id: randomUUID(), value: to, methodType: 'EMAIL', ...contact },
  pipelineEntryId: null,
  personName: name,
  factsUsed: 'Built a Postgres-backed job queue (profile fact, approved for emails).',
  evidence: 'example.com/careers lists a Backend Engineer opening (retrieved today).',
  promptVersion: null,
  model: null,
  senderStatus: 'DRAFT',
});

/**
 * Three drafts: one address that passes every CONTRACT 3a rule, one Unverified address,
 * and one labelled Valid that is a pattern guess (the review page explains why neither
 * of the last two can be approved).
 */
export const demoDrafts = (now: Date): CrmDraft[] => [
  draft(
    'asha.rao@northwind.example',
    'Asha Rao',
    'Backend role at Northwind Labs',
    'Hi Asha,\n\nI saw the Backend Engineer opening at Northwind Labs. I have built Postgres-backed job queues and would like to talk about the role.\n\nThanks,\nThe owner',
    {
      verificationState: 'VALID',
      source: 'PUBLIC_PAGE',
      verificationProvider: 'Demo check',
      verifiedAt: now.toISOString(),
      verifiedAddress: 'asha.rao@northwind.example',
    },
  ),
  draft('lee@contoso.example', 'Lee Chen', 'Platform team at Contoso', 'Hi Lee,\n\nA short note about the platform team opening.\n\nThanks', {
    verificationState: 'UNVERIFIED',
    source: 'PUBLIC_PAGE',
    verificationProvider: null,
    verifiedAt: null,
    verifiedAddress: null,
  }),
  draft('sam.patel@fabrikam.example', 'Sam Patel', 'Data platform at Fabrikam', 'Hi Sam,\n\nA short note about the data platform opening.\n\nThanks', {
    verificationState: 'VALID',
    source: 'PATTERN_GUESS',
    verificationProvider: 'Demo check',
    verifiedAt: now.toISOString(),
    verifiedAddress: 'sam.patel@fabrikam.example',
  }),
];
