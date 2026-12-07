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
  // T12: found by category (Cf, Cc, Co, Cn, Zl, Zp) or the Unicode Default_Ignorable_Code_Point property, not a list.
  ['Arabic letter mark (bidi control)', '\u{061C}', 'U+061C'],
  ['invisible times', '\u{2062}', 'U+2062'],
  ['invisible separator', '\u{2063}', 'U+2063'],
  ['Hangul filler (a blank letter)', '\u{3164}', 'U+3164'],
  ['Hangul choseong filler', '\u{115F}', 'U+115F'],
  ['halfwidth Hangul filler', '\u{FFA0}', 'U+FFA0'],
  ['Mongolian vowel separator', '\u{180E}', 'U+180E'],
  ['combining grapheme joiner', '\u{034F}', 'U+034F'],
  ['Khmer inherent vowel', '\u{17B4}', 'U+17B4'],
  ['variation selector on a letter', '\u{FE00}', 'U+FE00'],
  ['supplementary variation selector', '\u{E0100}', 'U+E0100'],
  ['bell control character', '\u{0007}', 'U+0007'],
  ['delete control character', '\u{007F}', 'U+007F'],
  ['next line (C1 control)', '\u{0085}', 'U+0085'],
  ['escape', '\u{001B}', 'U+001B'],
  ['private use character', '\u{E000}', 'U+E000'],
  ['unassigned code point', '\u{0378}', 'U+0378'],
  ['shorthand format control', '\u{1BCA0}', 'U+1BCA0'],
  ['interlinear annotation anchor', '\u{FFF9}', 'U+FFF9'],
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

describe('what is not marked (T12)', () => {
  it('leaves tab, line feed and carriage return alone', () => {
    expect(countHidden('one\ttwo\r\nthree\n')).toBe(0);
  });

  it('leaves one emoji presentation selector after an emoji alone', () => {
    expect(countHidden('Thanks \u{2764}\u{FE0F} and \u{263A}\u{FE0E}, keycap 1\u{FE0F}\u{20E3}')).toBe(0);
  });

  it('marks variation selectors piled onto an emoji (data hidden in an emoji)', () => {
    expect(countHidden('\u{1F600}\u{FE0F}\u{FE01}\u{E0100}\u{E0101}')).toBe(3);
  });

  it('marks a variation selector that follows no emoji', () => {
    expect(countHidden('a\u{FE0F}')).toBe(1);
  });

  it('counts a lone surrogate', () => {
    expect(countHidden('a\u{D800}b')).toBe(1);
  });
});
