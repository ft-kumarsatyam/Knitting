// `npm run check:role`: checks the "Knitting agent" key against your running CRM. Reads only.
// The key comes from KNITTING_AGENT_API_KEY and is never printed.
import { ConfigError, readConfig } from '../src/config.ts';
import { createCrm } from '../src/crm.ts';
import { runLiveCheck } from '../src/live-check.ts';
import { redactSecrets } from '../src/redact.ts';

try {
  const config = readConfig(process.env);
  const results = await runLiveCheck(createCrm({ baseUrl: config.crmUrl, apiKey: config.apiKey }));

  for (const { label, expect, result, detail } of results) {
    console.log(`${result.padEnd(7)} ${expect === 'refused' ? 'must be refused' : 'must be readable'}: ${label} (${redactSecrets(detail, [config.apiKey])})`);
  }

  const failed = results.filter(({ result }) => result === 'FAIL').length;
  const unclear = results.filter(({ result }) => result === 'UNCLEAR').length;

  console.log(failed > 0 ? `${failed} check(s) failed: do not use this key. Run app/src/roles/agent-role.ts again.` : unclear > 0 ? `${unclear} check(s) unclear; see the lines above.` : 'All checks passed.');
  process.exitCode = failed > 0 ? 1 : 0;
} catch (error) {
  const message = error instanceof ConfigError || error instanceof Error ? error.message : 'The check could not run.';

  console.error(redactSecrets(message, [process.env.KNITTING_AGENT_API_KEY]));
  process.exitCode = 1;
}
