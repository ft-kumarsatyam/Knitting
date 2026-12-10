// Takes API keys out of text that is about to be stored or shown. Call it before cutting the
// text short: half a key no longer matches.
const KEY_SHAPE = /sk-ant-[A-Za-z0-9_-]+/g;

// Characters that show nothing and can be put inside a key to stop it matching: the joiners, the
// soft hyphen, the variation selectors, and the zero-width and word-joiner marks. The ordinary
// text cleaner keeps the joiners (Indian scripts need them), so a key written with one inside
// would get through. They are left out of the copy that is searched, and only of that copy:
// text without a key keeps every one of them.
const INVISIBLE = /[­​-‍⁠﻿︀-️]|\uDB40[\uDD00-\uDDEF]/;
const INVISIBLE_ALL = new RegExp(INVISIBLE.source, 'g');

const redactPlain = (text: string, key?: string): string => (key ? text.split(key).join('[key]') : text).replace(KEY_SHAPE, '[key]');

export const redactKeys = (text: string, key?: string): string => {
  if (!INVISIBLE.test(text)) return redactPlain(text, key);

  // Search a copy without the invisible characters, and blank the span of the original that each
  // match came from, the invisible characters inside it included.
  const original = Array.from(text);
  const kept: string[] = [];
  const origin: number[] = [];

  original.forEach((character, at) => {
    if (INVISIBLE_ALL.test(character)) {
      INVISIBLE_ALL.lastIndex = 0;

      return;
    }

    INVISIBLE_ALL.lastIndex = 0;
    kept.push(character);
    // One entry per UTF-16 unit, so a match offset maps straight back to a character of the original.
    for (let unit = 0; unit < character.length; unit += 1) origin.push(at);
  });

  const searched = kept.join('');
  const spans: [number, number][] = [];
  const add = (start: number, length: number) => {
    if (length > 0) spans.push([origin[start]!, origin[start + length - 1]!]);
  };

  if (key) {
    for (let from = searched.indexOf(key); from !== -1 && key.length > 0; from = searched.indexOf(key, from + key.length)) add(from, key.length);
  }

  for (const match of searched.matchAll(KEY_SHAPE)) add(match.index!, match[0].length);

  if (spans.length === 0) return text;

  const blank = new Set<number>();
  const starts = new Set<number>();

  for (const [from, to] of spans.sort((a, b) => a[0] - b[0])) {
    if (!blank.has(from)) starts.add(from);

    for (let at = from; at <= to; at += 1) blank.add(at);
  }

  return original.map((character, at) => (starts.has(at) ? '[key]' : blank.has(at) ? '' : character)).join('');
};
