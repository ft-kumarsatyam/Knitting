// `npm run probe:role -- --yes`: the owner's probe of the "Knitting agent" key against the running
// CRM. It tries every forbidden read and write and prints PASS or FAIL per line. It writes a few
// records marked "Role probe (safe to delete)". Never run by an agent. The key comes from
// KNITTING_AGENT_API_KEY and is never printed. See src/probe-role.ts for what it does.
import { ConfigError, readConfig } from '../src/config.ts';
import { formatReport, ProbeError, runProbe } from '../src/probe-role.ts';
import { redactSecrets } from '../src/redact.ts';

const key = process.env.KNITTING_AGENT_API_KEY;

try {
  if (!process.argv.includes('--yes')) {
    console.log('This probe tries every read and write the Knitting agent key must be refused, against your running CRM.');
    console.log('It makes a few records named "Role probe (safe to delete)" (an agent run, a step, a research note, an empty proposal).');
    console.log('Run it only yourself, with the Knitting agent key (never an Admin key), after a backup:');
    console.log('  read -rs KNITTING_AGENT_API_KEY && export KNITTING_AGENT_API_KEY');
    console.log('  npm run probe:role -- --yes; unset KNITTING_AGENT_API_KEY');
    process.exitCode = 2;
  } else {
    const config = readConfig(process.env);
    const report = await runProbe({ baseUrl: config.crmUrl, apiKey: config.apiKey });

    for (const line of formatReport(report, config.apiKey)) console.log(line);

    process.exitCode = report.lines.some((line) => line.result === 'FAIL') ? 1 : 0;
  }
} catch (error) {
  const message = error instanceof ConfigError || error instanceof ProbeError || error instanceof Error ? error.message : 'The probe could not run.';

  console.error(redactSecrets(message, [key]));
  process.exitCode = 1;
}
