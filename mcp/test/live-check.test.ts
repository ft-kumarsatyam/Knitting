// The owner's live check of the agent key, run here against the stand-in CRM.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { PROBES, runLiveCheck } from '../src/live-check.ts';
import { fakeCrm, sampleTables } from './support/fake-crm.ts';

describe('live role check', () => {
  it('passes when every forbidden read is refused and every needed read works', async () => {
    const forbidden = ['campaignContacts', 'contactMethods'];
    const { crm } = fakeCrm(sampleTables(), { forbidden });
    const results = await runLiveCheck(crm);
    const refusedLists = new Set(PROBES.filter((probe) => probe.expect === 'refused').map((probe) => probe.list));

    // The stand-in refuses whole lists only; field-level refusals show as unclear here.
    for (const result of results) {
      const probe = PROBES.find((entry) => entry.label === result.label)!;

      if (probe.expect === 'readable') assert.equal(result.result, 'PASS', result.label);
      else if (forbidden.includes(probe.list)) assert.equal(result.result, 'PASS', result.label);
      else assert.notEqual(result.result, 'FAIL', result.label);
    }

    assert.ok(refusedLists.has('outreachMessages'));
  });

  it('fails when the key can read a sender copy field', async () => {
    const tables = sampleTables();

    tables.outreachMessages![0]!.senderStatus = 'SENT';

    // The stand-in's key is not refused the sender copy fields here: that is the leak being checked for.
    const { crm } = fakeCrm(tables, { forbiddenFields: [] });
    const results = await runLiveCheck(crm);

    assert.equal(results.find((result) => result.label === 'draft senderStatus (sender copy)')!.result, 'FAIL');
  });

  it('fails when the key can read pipeline entries (an Admin key)', async () => {
    const tables = sampleTables();

    tables.campaignContacts = [{ id: 'entry-1', outcome: 'OPT_OUT' }];

    const { crm } = fakeCrm(tables, { forbidden: [] });
    const results = await runLiveCheck(crm);

    assert.equal(results.find((result) => result.label === 'pipeline entries')!.result, 'FAIL');
    assert.equal(results.find((result) => result.label === 'pipeline entry outcome')!.result, 'FAIL');
  });

  it('writes nothing', async () => {
    const { crm, writes, requests } = fakeCrm(sampleTables());

    await runLiveCheck(crm);

    assert.deepEqual(writes, []);
    assert.equal(requests.some((request) => /mutation/.test(request.query)), false);
  });
});
