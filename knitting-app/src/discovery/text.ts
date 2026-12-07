// Everything from a page, feed or file is untrusted text: it is cleaned, shortened and
// stored as data. Nothing in it is ever followed as an instruction.

// Control characters, and characters that hide or reorder text. ZWNJ and ZWJ stay: Indian scripts need them.
const UNWANTED = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|\uDB40[\uDC00-\uDC7F]/g;

export const truncate = (value: string, length: number) => {
  const characters = Array.from(value);

  return characters.length <= length ? value : `${characters.slice(0, length - 1).join('').trimEnd()}…`;
};

// One line, no hidden characters, bounded length.
export const cleanLine = (value: unknown, length = 200): string => {
  if (typeof value !== 'string') return '';

  return truncate(value.replace(/\r\n?|\n|\t/g, ' ').replace(UNWANTED, '').replace(/\s+/g, ' ').trim(), length);
};

export const cleanBlock = (value: unknown, length = 5000): string => {
  if (typeof value !== 'string') return '';

  const text = value
    .replace(/\r\n?/g, '\n')
    .replace(UNWANTED, '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return truncate(text, length);
};

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  hellip: '…',
};

export const decodeEntities = (value: string) =>
  value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] !== '#') return ENTITIES[entity.toLowerCase()] ?? match;

    const code = entity[1]?.toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));

    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });

// For storing as plain text only. The result is never rendered as HTML.
export const htmlToText = (html: string) =>
  decodeEntities(
    html
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/(p|div|li|h[1-6]|ul|ol|tr)\s*>|<br\s*\/?>/gi, '\n')
      .replace(/<[^<>]*>/g, ' '),
  );

export const toIsoDate = (value: unknown): string | undefined => {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
};
