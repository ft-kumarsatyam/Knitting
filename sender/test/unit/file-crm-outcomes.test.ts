import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FileCrm } from '../../src/crm/file-crm.ts';
import { CrmUnavailableError } from '../../src/crm/types.ts';

// The local demo's fake CRM file can carry pipeline entries, so the M3 block can be tried by hand.
describe('fake CRM file: opt-outs and bounces on pipeline entries (M3)', () => {
  let dir: string;
  let path: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'file-crm-'));
    path = join(dir, 'fake-crm.json');
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const draft = (id: string, to: string, personId: string | null, pipelineEntryId: string | null) => ({
    id,
    subject: 'S',
    body: 'B',
    draftVersion: 1,
    contactMethod: { id: `cm-${id}`, value: to, methodType: 'EMAIL', verificationState: 'VALID', personId },
    pipelineEntryId,
    factsUsed: null,
    evidence: null,
    promptVersion: null,
    model: null,
    senderStatus: 'DRAFT',
  });

  it('finds an opt-out on the draft’s entry and a bounce on another draft to a variant of the address', async () => {
    writeFileSync(
      path,
      JSON.stringify({
        outreachMessages: [draft('a', 'lee@contoso.example', null, 'pe-a'), draft('b', 'Lee+old@contoso.example', 'p-b', 'pe-b')],
        pipelineEntries: [
          { id: 'pe-a', outcome: 'OPT_OUT' },
          { id: 'pe-b', personId: 'p-b', outcome: 'BOUNCED' },
        ],
      }),
    );

    const outcomes = await new FileCrm(path).blockingOutcomes({
      address: 'lee@contoso.example',
      contactMethodId: 'cm-a',
      personId: null,
      pipelineEntryId: 'pe-a',
    });

    expect(outcomes).toEqual([
      { entryId: 'pe-a', outcome: 'OPT_OUT', match: 'draft' },
      { entryId: 'pe-b', outcome: 'BOUNCED', match: 'address' },
    ]);
  });

  it('finds nothing in a file without pipeline entries', async () => {
    writeFileSync(path, JSON.stringify({ outreachMessages: [draft('a', 'lee@contoso.example', null, null)] }));

    await expect(
      new FileCrm(path).blockingOutcomes({ address: 'lee@contoso.example', contactMethodId: 'cm-a', personId: null, pipelineEntryId: null }),
    ).resolves.toEqual([]);
  });

  it('treats a malformed pipelineEntries value as unreachable', async () => {
    writeFileSync(path, JSON.stringify({ outreachMessages: [], pipelineEntries: 'nope' }));

    await expect(
      new FileCrm(path).blockingOutcomes({ address: 'x@example.test', contactMethodId: 'cm', personId: null, pipelineEntryId: null }),
    ).rejects.toBeInstanceOf(CrmUnavailableError);
  });
});
