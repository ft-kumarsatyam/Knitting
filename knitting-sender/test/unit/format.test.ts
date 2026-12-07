import { describe, expect, it } from 'vitest';

import { countHidden, splitHidden } from '../../src/web/format.ts';

// Written with escapes so the test file itself shows what each character is.
const CASES: [string, string, string][] = [
  ['zero-width space', '\u{200B}', 'ZWSP'],
  ['left-to-right mark', '\u{200E}', 'LRM'],
  ['right-to-left mark', '\u{200F}', 'RLM'],
  ['soft hyphen', '\u{00AD}', 'SHY'],
  ['line separator', '\u{2028}', 'LS'],
  ['paragraph separator', '\u{2029}', 'PS'],
  ['tag begin', '\u{E0001}', 'U+E0001'],
  ['tag latin small a', '\u{E0061}', 'U+E0061'],
  ['cancel tag', '\u{E007F}', 'U+E007F'],
  ['bidi override', '\u{202E}', 'U+202E'],
];

describe('hidden characters are marked on the review page (G2 L5)', () => {
  for (const [label, char, name] of CASES) {
    it(`marks a ${label}`, () => {
      const text = `pay${char}now`;

      expect(countHidden(text)).toBe(1);
      expect(splitHidden(text)).toEqual([
        { text: 'pay', hidden: false },
        { text: `⟨${name}⟩`, hidden: true },
        { text: 'now', hidden: false },
      ]);
    });
  }

  it('counts a run of tag characters one by one and leaves ordinary text alone', () => {
    const smuggled = 'hi\u{E0069}\u{E0067}\u{E006E}\u{E006F}\u{E0072}\u{E0065}';

    expect(countHidden(smuggled)).toBe(6);
    expect(countHidden('Plain text, with a hyphen-minus and an emoji \u{1F600}.')).toBe(0);
  });
});
