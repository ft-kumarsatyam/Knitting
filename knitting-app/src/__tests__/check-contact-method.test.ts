import { beforeEach, describe, expect, it, vi } from 'vitest';

import onUpdated from 'src/logic-functions/check-contact-method-on-updated';
import contactMethodObject from 'src/objects/contact-method.object';
import { getContactMethodCorrections } from 'src/utils/check-contact-method';

const mutation = vi.fn();

vi.mock('twenty-client-sdk/core', () => ({
  CoreApiClient: class {
    mutation = mutation;
  },
}));

const verified = {
  name: 'person@example.com',
  methodType: 'EMAIL',
  source: 'PUBLIC_PAGE',
  verificationState: 'VALID',
  verificationProvider: 'reacher',
  verifiedAt: '2026-12-01T00:00:00.000Z',
  verifiedAddress: 'person@example.com',
};

describe('getContactMethodCorrections', () => {
  it('leaves a backed verification alone', () => {
    expect(getContactMethodCorrections(verified)).toEqual({});
  });

  it('normalises email addresses', () => {
    expect(getContactMethodCorrections({ ...verified, name: ' Person@Example.COM ' })).toEqual({
      name: 'person@example.com',
    });
  });

  it('keeps the case of profile links', () => {
    expect(
      getContactMethodCorrections({ name: 'https://example.com/In/Person/', methodType: 'PROFILE_LINK' }),
    ).toEqual({ name: 'https://example.com/In/Person' });
  });

  it.each([
    ['a guessed pattern', { source: 'PATTERN_GUESS' }],
    ['no verifier', { verificationProvider: '  ' }],
    ['no verification time', { verifiedAt: null }],
  ])('withdraws VALID for %s', (_case, change) => {
    expect(getContactMethodCorrections({ ...verified, ...change })).toEqual({
      verificationState: 'UNVERIFIED',
    });
  });
});

const record = {
  ...verified,
  verificationReason: 'accepted by the mail server',
  confidence: 90,
  lastCheckedAt: '2026-12-01T00:00:00.000Z',
};

const cleared = {
  verificationState: 'UNVERIFIED',
  verificationProvider: null,
  verifiedAt: null,
  verificationReason: null,
  confidence: null,
  lastCheckedAt: null,
  verifiedAddress: null,
};

const LATER = '2026-12-08T00:00:00.000Z';

describe('changing the address', () => {
  it.each([
    ['another person', 'someone@example.com'],
    ['one letter', 'persom@example.com'],
    ['another domain', 'person@example.org'],
    ['a plus tag', 'person+x@example.com'],
    ['a hidden character inside', 'per\u200Bson@example.com'],
  ])('to %s withdraws Valid and clears the verification record', (_case, name) => {
    expect(getContactMethodCorrections({ ...record, name }, record)).toEqual(cleared);
  });

  it('to nothing clears it too', () => {
    expect(getContactMethodCorrections({ ...record, name: null }, record)).toEqual(cleared);
  });

  it('resets and normalises in one correction', () => {
    expect(getContactMethodCorrections({ ...record, name: ' Other@Example.com ' }, record)).toEqual({
      name: 'other@example.com',
      ...cleared,
    });
  });

  it.each(['PERSON@Example.COM', '  person@example.com  '])('by case or surrounding space only keeps the result (%j)', (name) => {
    expect(getContactMethodCorrections({ ...record, name }, record)).toEqual({ name: 'person@example.com' });
  });

  it.each(['INVALID', 'RISKY', 'CATCH_ALL', 'UNKNOWN'])('drops an old %s result, which was about the old address', (state) => {
    expect(
      getContactMethodCorrections({ ...record, name: 'other@example.com', verificationState: state }, { ...record, verificationState: state }),
    ).toEqual(cleared);
  });

  it('drops a leftover record on an unverified address, so Valid cannot borrow it', () => {
    const leftover = { ...record, verificationState: 'UNVERIFIED' };

    expect(getContactMethodCorrections({ ...leftover, name: 'other@example.com' }, leftover)).toEqual({
      verificationProvider: null,
      verifiedAt: null,
      verificationReason: null,
      confidence: null,
      lastCheckedAt: null,
      verifiedAddress: null,
    });
  });

  it('changes nothing on an address that was never checked', () => {
    const fresh = { name: 'person@example.com', verificationState: 'UNVERIFIED' };

    expect(getContactMethodCorrections({ ...fresh, name: 'other@example.com' }, fresh)).toEqual({});
  });

  it('keeps a verifier\'s result written together with the new address', () => {
    const written = { ...record, name: 'other@example.com', verifiedAddress: 'other@example.com', verificationProvider: 'reacher', verifiedAt: LATER };

    expect(getContactMethodCorrections(written, record)).toEqual({});
    expect(getContactMethodCorrections(written, { name: 'person@example.com', verificationState: 'UNVERIFIED' })).toEqual({});
  });

  it('still refuses Valid for a guess written together with a result', () => {
    const written = { ...record, name: 'other@example.com', verifiedAddress: 'other@example.com', source: 'PATTERN_GUESS', verifiedAt: LATER };

    expect(getContactMethodCorrections(written, record)).toEqual({ verificationState: 'UNVERIFIED' });
  });

  it.each([
    ['the old time written another way', { verifiedAt: '2026-12-01T00:00:00+00:00' }],
    ['a new time with nobody named', { verifiedAt: LATER, verificationProvider: ' ' }],
    ['only the state set again', {}],
  ])('does not count %s as a new verification', (_case, change) => {
    const corrections = getContactMethodCorrections({ ...record, name: 'other@example.com', ...change }, record);

    expect(corrections.verificationState).toBe('UNVERIFIED');
    expect(corrections.verifiedAt).toBeNull();
  });

  it('settles after one pass', () => {
    const changed = { ...record, name: ' Other@Example.com ' };
    const corrected = { ...changed, ...getContactMethodCorrections(changed, record) };

    expect(getContactMethodCorrections(corrected, changed)).toEqual({});
  });

  it('of a profile link ignores case and a trailing slash', () => {
    const link = { ...record, name: 'https://example.com/in/person', methodType: 'PROFILE_LINK' };

    expect(getContactMethodCorrections({ ...link, name: 'https://example.com/In/Person/' }, link)).toEqual({
      name: 'https://example.com/In/Person',
    });
  });
});

describe('the update trigger', () => {
  beforeEach(() => mutation.mockReset());

  it('writes the reset to the changed record', async () => {
    await (onUpdated.config.handler as (event: object) => Promise<unknown>)({
      recordId: 'm1',
      properties: { before: record, after: { ...record, name: 'other@example.com' } },
    });

    expect(mutation).toHaveBeenCalledWith({ updateContactMethod: { __args: { id: 'm1', data: cleared }, id: true } });
  });

  it('writes nothing for an unrelated change', async () => {
    await (onUpdated.config.handler as (event: object) => Promise<unknown>)({
      recordId: 'm1',
      properties: { before: record, after: record },
    });

    expect(mutation).not.toHaveBeenCalled();
  });
});

// CONTRACT 3a: VALID counts only for the address in verifiedAddress.
describe('the checked address', () => {
  // As the owner has it halfway through recording a check by hand: who and when, not yet Valid.
  const unchecked = { name: 'person@example.com', methodType: 'EMAIL', source: 'PUBLIC_PAGE', verificationState: 'UNVERIFIED' };
  const named = { ...unchecked, verificationProvider: 'me', verifiedAt: null };
  // Saved before the field existed.
  const legacy = { ...verified, verifiedAddress: '' };

  it('is filled when the owner enters the check time', () => {
    expect(getContactMethodCorrections({ ...named, verifiedAt: LATER }, named)).toEqual({ verifiedAddress: 'person@example.com' });
  });

  it('is filled when the owner sets Valid on a backed record', () => {
    const backed = { ...named, verifiedAt: LATER };

    expect(getContactMethodCorrections({ ...backed, verificationState: 'VALID' }, backed)).toEqual({
      verifiedAddress: 'person@example.com',
    });
  });

  it('is filled when only the capitals of the address changed in that update', () => {
    expect(getContactMethodCorrections({ ...named, name: 'Person@Example.com', verifiedAt: LATER }, named)).toEqual({
      name: 'person@example.com',
      verifiedAddress: 'person@example.com',
    });
  });

  it('is not filled by an edit that records no check, so an old Valid record is not vouched for', () => {
    expect(getContactMethodCorrections({ ...legacy, confidence: 50 }, legacy)).toEqual({});
    expect(getContactMethodCorrections({ ...legacy, verificationProvider: 'Me' }, legacy)).toEqual({});
  });

  it('is filled for an old Valid record once its check time is entered again', () => {
    expect(getContactMethodCorrections({ ...legacy, verifiedAt: LATER }, legacy)).toEqual({ verifiedAddress: 'person@example.com' });
  });

  it('is not filled by the update that changed the address, which loses Valid', () => {
    const changed = { ...legacy, name: 'other@example.com', verifiedAt: LATER };

    expect(getContactMethodCorrections(changed, legacy)).toEqual({
      verificationState: 'UNVERIFIED',
      verificationProvider: null,
      verifiedAt: null,
    });
  });

  it('is not filled on a new record, which cannot start as Valid without it', () => {
    expect(getContactMethodCorrections(legacy)).toEqual({ verificationState: 'UNVERIFIED' });
  });

  it('is not filled without who checked, or for a profile link', () => {
    expect(getContactMethodCorrections({ ...unchecked, verifiedAt: LATER }, unchecked)).toEqual({});

    const link = { ...named, name: 'https://example.com/in/person', methodType: 'PROFILE_LINK' };

    expect(getContactMethodCorrections({ ...link, verifiedAt: LATER }, link)).toEqual({});
  });

  it('withdraws Valid and the whole result when it names another address', () => {
    const other = { ...record, verifiedAddress: 'other@example.com' };

    expect(getContactMethodCorrections(other, record)).toEqual(cleared);
    expect(getContactMethodCorrections(other)).toEqual(cleared);
  });

  it('is kept trimmed and lowercased', () => {
    expect(getContactMethodCorrections({ ...record, verifiedAddress: ' Person@Example.com ' }, record)).toEqual({
      verifiedAddress: 'person@example.com',
    });
  });

  it('settles after one pass', () => {
    const entered = { ...named, verifiedAt: LATER, verificationState: 'VALID' };
    const filled = { ...entered, ...getContactMethodCorrections(entered, named) };

    expect(getContactMethodCorrections(filled, entered)).toEqual({});
  });

  it('is a text field of its own on the contact method', () => {
    const fields = contactMethodObject.config.fields as { name: string; type: string; universalIdentifier: string }[];

    expect(fields.find(({ name }) => name === 'verifiedAddress')).toMatchObject({ type: 'TEXT' });
    expect(contactMethodObject.errors).toEqual([]);
  });
});
