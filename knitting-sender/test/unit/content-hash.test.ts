import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { canonicalContent, contentHash } from '../../src/core/content-hash.ts';

const base = {
  from: 'owner@example.test',
  to: 'Person@Example.test',
  subject: 'Hello',
  body: 'Line one\r\nLine two\rLine three\n',
  contactMethodId: 'cm-1',
  draftVersion: 3,
};

describe('content hash (CONTRACT section 4)', () => {
  it('is SHA-256 of canonical JSON with sorted keys, lowercased trimmed to, and \\n line endings', () => {
    const canonical = canonicalContent({ ...base, to: '  Person@Example.test ' });

    expect(canonical).toBe(
      JSON.stringify({
        body: 'Line one\nLine two\nLine three\n',
        contactMethodId: 'cm-1',
        draftVersion: 3,
        from: 'owner@example.test',
        subject: 'Hello',
        to: 'person@example.test',
      }),
    );
    expect(contentHash(base)).toBe(createHash('sha256').update(canonical, 'utf8').digest('hex'));
  });

  it('does not change for case or whitespace around the recipient, or for line-ending style', () => {
    expect(contentHash({ ...base, to: ' PERSON@example.TEST ' })).toBe(contentHash(base));
    expect(contentHash({ ...base, body: 'Line one\nLine two\nLine three\n' })).toBe(contentHash(base));
  });

  it.each([
    ['from', { from: 'other@example.test' }],
    ['to', { to: 'someone@example.test' }],
    ['subject', { subject: 'Hello!' }],
    ['body', { body: 'Line one\nLine two\nLine three' }],
    ['contactMethodId', { contactMethodId: 'cm-2' }],
    ['draftVersion', { draftVersion: 4 }],
  ])('changes when %s changes', (_field, change) => {
    expect(contentHash({ ...base, ...change })).not.toBe(contentHash(base));
  });
});
