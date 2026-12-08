/**
 * Characters that can hide or reorder meaning on screen, found by Unicode
 * property instead of a hand-kept list (T12):
 *
 * - General category C: Cf format characters (zero-width, bidi marks, embeddings,
 *   overrides and isolates, U+061C, invisible operators U+2061 to U+2064, BOM,
 *   soft hyphen, tag characters U+E0000 to U+E007F), Cc controls, Cs lone
 *   surrogates, Co private use and Cn unassigned code points.
 * - Zl and Zp: line and paragraph separators.
 * - Default_Ignorable_Code_Point: characters that render as nothing although they
 *   are letters or marks, such as the Hangul fillers U+3164, U+115F, U+1160 and
 *   U+FFA0, U+034F, U+17B4 and the variation selectors.
 *
 * Not marked: tab, line feed and carriage return, and one emoji presentation
 * selector (U+FE0E or U+FE0F) directly after an emoji, as in a red heart. Further
 * selectors piled onto an emoji can carry hidden data, so they are marked.
 * A non-breaking space is marked only at a line end, where it cannot be seen.
 *
 * Cn depends on the Unicode version of this Node.js build: a character newer than
 * that (for example a new emoji) is marked until Node.js is updated.
 */
const HIDDEN =
  /(?<!\p{Emoji})[\u{FE0E}\u{FE0F}]|(?![\t\n\r\u{FE0E}\u{FE0F}])[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]|\u{00A0}(?=\n|$)/gu;

const HIDDEN_NAMES: Record<string, string> = {
  '\u{200B}': 'ZWSP',
  '\u{200C}': 'ZWNJ',
  '\u{200D}': 'ZWJ',
  '\u{200E}': 'LRM',
  '\u{200F}': 'RLM',
  '\u{2060}': 'WJ',
  '\u{FEFF}': 'BOM',
  '\u{00A0}': 'NBSP',
  '\u{00AD}': 'SHY',
  '\u{2028}': 'LS',
  '\u{2029}': 'PS',
};

export const hiddenName = (char: string): string =>
  HIDDEN_NAMES[char] ?? `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;

/** The marker shown in place of a hidden character, for example ⟨U+202E⟩. */
export const hiddenMarker = (char: string): string => `⟨${hiddenName(char)}⟩`;

export const countHidden = (text: string): number => (text.match(HIDDEN) ?? []).length;

/** Text with every hidden character replaced by its marker (for attributes and plain text). */
export const markHiddenText = (text: string): string => text.replace(HIDDEN, hiddenMarker);

/** Splits text into plain parts and hidden-character markers, for escaped rendering. */
export const splitHidden = (text: string): { text: string; hidden: boolean }[] => {
  const parts: { text: string; hidden: boolean }[] = [];
  let last = 0;

  for (const match of text.matchAll(HIDDEN)) {
    if (match.index! > last) parts.push({ text: text.slice(last, match.index), hidden: false });
    parts.push({ text: hiddenMarker(match[0]), hidden: true });
    last = match.index! + match[0].length;
  }

  if (last < text.length) parts.push({ text: text.slice(last), hidden: false });

  return parts;
};
