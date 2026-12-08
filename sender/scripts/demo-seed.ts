// `npm run demo:seed`: writes sample contacts and drafts into the fake CRM file
// (data/fake-crm.json) for the local demo. Neutral example data only.
import { resolve } from 'node:path';

import { demoDrafts } from '../src/crm/demo-drafts.ts';
import { FileCrm } from '../src/crm/file-crm.ts';
import { readEnvFile } from '../src/db/env-file.ts';
import { LOCAL_ENV_FILE, SENDER_ROOT } from '../src/db/paths.ts';

const env = { ...readEnvFile(LOCAL_ENV_FILE), ...process.env };
const file = resolve(SENDER_ROOT, env.SENDER_FAKE_CRM_FILE ?? 'data/fake-crm.json');
const drafts = demoDrafts(new Date());

new FileCrm(file).seed(drafts);

console.log(
  `Wrote ${drafts.length} sample drafts to ${file}: one address can be approved, one is Unverified, one is a pattern guess. ` +
    'Edit that file to simulate a change in the CRM.',
);
