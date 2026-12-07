// `npm run demo:seed`: writes a sample contact and draft into the fake CRM file
// (data/fake-crm.json) for the local demo. Neutral example data only.
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

import { FileCrm } from '../src/crm/file-crm.ts';
import { readEnvFile } from '../src/db/env-file.ts';
import { LOCAL_ENV_FILE, SENDER_ROOT } from '../src/db/paths.ts';

const env = { ...readEnvFile(LOCAL_ENV_FILE), ...process.env };
const file = resolve(SENDER_ROOT, env.SENDER_FAKE_CRM_FILE ?? 'data/fake-crm.json');
const crm = new FileCrm(file);

const draft = (to: string, name: string, subject: string, body: string, verificationState = 'VALID') => ({
  id: randomUUID(),
  subject,
  body,
  draftVersion: 1,
  contactMethod: {
    id: randomUUID(),
    value: to,
    methodType: 'EMAIL',
    verificationState,
    // A demo verification record (shown on the review page); none for unverified addresses.
    verificationProvider: verificationState === 'VALID' ? 'Demo check' : null,
    verifiedAt: verificationState === 'VALID' ? new Date().toISOString() : null,
  },
  pipelineEntryId: null,
  personName: name,
  factsUsed: 'Built a Postgres-backed job queue (profile fact, approved for emails).',
  evidence: 'example.com/careers lists a Backend Engineer opening (retrieved today).',
  promptVersion: null,
  model: null,
  senderStatus: 'DRAFT',
});

crm.seed([
  draft(
    'asha.rao@northwind.example',
    'Asha Rao',
    'Backend role at Northwind Labs',
    'Hi Asha,\n\nI saw the Backend Engineer opening at Northwind Labs. I have built Postgres-backed job queues and would like to talk about the role.\n\nThanks,\nThe owner',
  ),
  draft(
    'lee@contoso.example',
    'Lee Chen',
    'Platform team at Contoso',
    'Hi Lee,\n\nA short note about the platform team opening.\n\nThanks',
    'UNVERIFIED',
  ),
]);

console.log(`Wrote 2 sample drafts to ${file}. Edit that file to simulate a change in the CRM.`);
