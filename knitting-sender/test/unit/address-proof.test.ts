import { describe, expect, it } from 'vitest';

import { addressProblem, addressProblemText, type AddressEvidence } from '../../src/core/address-proof.ts';

// CONTRACT section 3a: the CRM label alone is not enough.
const proven: AddressEvidence = {
  verificationState: 'VALID',
  source: 'PUBLIC_PAGE',
  verificationProvider: 'Hunter',
  verifiedAt: '2026-03-10T05:00:00.000Z',
  verifiedAddress: 'asha@northwind.example',
};
const TO = 'asha@northwind.example';

describe('when an address may be sent to (CONTRACT section 3a)', () => {
  it('passes only when every rule holds', () => {
    expect(addressProblem(proven, TO)).toBeNull();
    expect(addressProblem({ ...proven, verifiedAt: new Date('2026-03-10T05:00:00Z') }, TO)).toBeNull();
  });

  it('needs verificationState VALID', () => {
    for (const state of ['UNVERIFIED', 'RISKY', 'CATCH_ALL', 'UNKNOWN', 'valid', '', null, undefined]) {
      expect(addressProblem({ ...proven, verificationState: state }, TO)).toBe('not_valid');
    }
  });

  it('refuses a pattern guess, and an origin nobody stated counts as a guess', () => {
    for (const source of ['PATTERN_GUESS', ' pattern_guess ', null, undefined, '', '   ']) {
      expect(addressProblem({ ...proven, source }, TO)).toBe('guessed');
    }

    for (const source of ['PUBLIC_PAGE', 'USER_IMPORT', 'HUNTER', 'PROSPEO', 'OTHER']) {
      expect(addressProblem({ ...proven, source }, TO)).toBeNull();
    }
  });

  it('needs who checked it and when', () => {
    for (const change of [
      { verificationProvider: null },
      { verificationProvider: '  ' },
      { verifiedAt: null },
      { verifiedAt: 'not a date' },
      { verifiedAt: new Date(Number.NaN) },
    ]) {
      expect(addressProblem({ ...proven, ...change }, TO)).toBe('no_check_record');
    }
  });

  it('needs verifiedAddress to be the recipient, trimmed and lowercased', () => {
    expect(addressProblem({ ...proven, verifiedAddress: '  Asha@Northwind.EXAMPLE ' }, ' ASHA@northwind.example')).toBeNull();

    for (const verifiedAddress of [null, undefined, '', 'asha.rao@northwind.example', 'asha+x@northwind.example']) {
      expect(addressProblem({ ...proven, verifiedAddress }, TO)).toBe('address_not_checked');
    }
  });

  it('reports the first rule that fails, in contract order', () => {
    expect(addressProblem({ verificationState: 'RISKY', source: null, verificationProvider: null, verifiedAt: null, verifiedAddress: null }, TO)).toBe(
      'not_valid',
    );
    expect(addressProblem({ ...proven, source: 'PATTERN_GUESS', verificationProvider: null, verifiedAddress: null }, TO)).toBe('guessed');
    expect(addressProblem({ ...proven, verifiedAt: null, verifiedAddress: null }, TO)).toBe('no_check_record');
  });

  it('explains each problem in plain words', () => {
    expect(addressProblemText('not_valid', { ...proven, verificationState: 'RISKY' }, TO)).toBe(
      'The address is Risky, not Valid. Verify it in Knitting first.',
    );
    expect(addressProblemText('guessed', { ...proven, source: 'PATTERN_GUESS' }, TO)).toContain('pattern guess');
    expect(addressProblemText('guessed', { ...proven, source: null }, TO)).toContain('does not say where the address came from');
    expect(addressProblemText('no_check_record', { ...proven, verifiedAt: null }, TO)).toContain('no record of who checked it and when');
    expect(addressProblemText('address_not_checked', { ...proven, verifiedAddress: null }, TO)).toContain('which address was checked');
    expect(addressProblemText('address_not_checked', { ...proven, verifiedAddress: 'old@northwind.example' }, TO)).toContain(
      'The check in Knitting was for old@northwind.example, not this address.',
    );
  });
});
