// `npm run make:proposal -- --yes --person <id> --company <id> --fact <id> --subject "..." --body "..."`
// Makes ONE agent proposal as the Knitting agent key. The app then runs one paid check (up to $2.00 of
// your Claude budget). The key comes from KNITTING_AGENT_API_KEY and is never printed or put on the
// command line. See src/make-proposal.ts and docs/OWNER_TASKS.md section 2f.
import { parseArgs } from 'node:util';

import { ConfigError, readConfig } from '../src/config.ts';
import { createCrm } from '../src/crm.ts';
import { makeProposal } from '../src/make-proposal.ts';
import { redactSecrets } from '../src/redact.ts';

const key = process.env.KNITTING_AGENT_API_KEY;

try {
  const { values } = parseArgs({
    options: {
      yes: { type: 'boolean' },
      person: { type: 'string' },
      company: { type: 'string' },
      fact: { type: 'string' },
      job: { type: 'string' },
      subject: { type: 'string' },
      body: { type: 'string' },
    },
    strict: true,
  });

  if (!values.yes || !values.person || !values.company || !values.fact || !values.subject || !values.body) {
    console.log('Makes one agent proposal as the Knitting agent key. The Knitting app then runs one paid check (up to $2.00 of your Claude budget).');
    console.log('Needs: --yes --person <person id> --company <company id> --fact <approved fact id, for example skill:...> --subject "..." --body "..." [--job <job id>]');
    console.log('Give the key with: read -rs KNITTING_AGENT_API_KEY && export KNITTING_AGENT_API_KEY');
    process.exitCode = 2;
  } else {
    const config = readConfig(process.env);
    const made = await makeProposal(createCrm({ baseUrl: config.crmUrl, apiKey: config.apiKey }), {
      personId: values.person,
      companyId: values.company,
      factId: values.fact,
      jobId: values.job,
      subject: values.subject,
      body: values.body,
    });

    console.log(`Proposal ${made.proposalId} created (run ${made.runId}). Open "Agent proposals" in the CRM and reload after a minute: it should say "Saved as a draft" or "Rejected". "Why (only you see this)" has the reason.`);
  }
} catch (error) {
  console.error(redactSecrets(error instanceof ConfigError || error instanceof Error ? error.message : 'It could not run.', [key]));
  process.exitCode = 1;
}
