import { describe, expect, it } from 'vitest';

import { addressProblem } from '../../src/core/address-proof.ts';
import { demoDrafts } from '../../src/crm/demo-drafts.ts';

// `npm run demo:seed` writes these into the fake CRM file.
describe('demo seed drafts (CONTRACT 3a)', () => {
  const drafts = demoDrafts(new Date('2026-12-08T05:00:00Z'));
  const problemOf = (index: number) => addressProblem(drafts[index]!.contactMethod!, drafts[index]!.contactMethod!.value);

  it('has one draft whose address passes every rule, with source and checked address set', () => {
    expect(problemOf(0)).toBeNull();
    expect(drafts[0]!.contactMethod).toMatchObject({ source: expect.any(String), verifiedAddress: drafts[0]!.contactMethod!.value });
  });

  it('has one Unverified address and one Valid-labelled pattern guess, both refused', () => {
    expect(problemOf(1)).toBe('not_valid');
    expect(drafts[2]!.contactMethod!.verificationState).toBe('VALID');
    expect(problemOf(2)).toBe('guessed');
  });

  it('uses neutral example domains only', () => {
    for (const draft of drafts) expect(draft.contactMethod!.value).toMatch(/\.example$/);
  });
});
