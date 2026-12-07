import { describe, expect, it } from 'vitest';

import { getContactMethodCorrections } from 'src/utils/check-contact-method';

const verified = {
  name: 'person@example.com',
  methodType: 'EMAIL',
  source: 'PUBLIC_PAGE',
  verificationState: 'VALID',
  verificationProvider: 'reacher',
  verifiedAt: '2026-12-01T00:00:00.000Z',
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
