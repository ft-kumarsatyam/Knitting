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

// Pages and feeds are untrusted and can be large. Patterns such as "<tag[^>]*>[\s\S]*?</tag>"
// take quadratic time on input full of openings that never close, so the two walks below pass
// over the text once: each search starts where the last one ended.
export const MAX_PAGE_CHARACTERS = 3_000_000;
const MAX_HTML_CHARACTERS = 200_000;

export type Block = {
  name: 'script' | 'style' | 'comment';
  attributes: string;
  // Empty for a block that never closes.
  content: string;
  start: number;
  end: number;
};

// The scripts, styles and comments of a page, in order. One that never closes runs to the
// end, as in a browser.
export function* hiddenBlocks(html: string): Generator<Block> {
  const opening = /<(?:(script|style)(?=[\s/>])|!--)/gi;
  const closing = { script: /<\/script\s*>/gi, style: /<\/style\s*>/gi };

  for (let found = opening.exec(html); found; found = opening.exec(html)) {
    const name = (found[1]?.toLowerCase() ?? 'comment') as Block['name'];
    const block: Block = { name, attributes: '', content: '', start: found.index, end: html.length };

    if (name === 'comment') {
      const close = html.indexOf('-->', opening.lastIndex);

      if (close >= 0) {
        block.content = html.slice(opening.lastIndex, close);
        block.end = close + 3;
      }
    } else {
      const tagEnd = html.indexOf('>', opening.lastIndex);

      if (tagEnd >= 0) {
        block.attributes = html.slice(opening.lastIndex, tagEnd);
        closing[name].lastIndex = tagEnd + 1;

        const close = closing[name].exec(html);

        if (close) {
          block.content = html.slice(tagEnd + 1, close.index);
          block.end = closing[name].lastIndex;
        }
      }
    }

    yield block;
    opening.lastIndex = block.end;
  }
}

// What is inside each <name ...>...</name> of a feed. <name/> has nothing inside. The walk
// stops at the first one that never closes.
export function* xmlElements(xml: string, name: string): Generator<string> {
  const opening = new RegExp(`<${name}(?=[\\s/>])`, 'gi');
  const closing = new RegExp(`</${name}\\s*>`, 'gi');

  while (opening.exec(xml)) {
    const tagEnd = xml.indexOf('>', opening.lastIndex);

    if (tagEnd < 0) return;

    if (xml[tagEnd - 1] === '/') {
      opening.lastIndex = tagEnd + 1;
      continue;
    }

    closing.lastIndex = tagEnd + 1;

    const close = closing.exec(xml);

    if (!close) return;

    yield xml.slice(tagEnd + 1, close.index);
    opening.lastIndex = closing.lastIndex;
  }
}

const withoutHidden = (html: string) => {
  let visible = '';
  let kept = 0;

  for (const { start, end } of hiddenBlocks(html)) {
    visible += `${html.slice(kept, start)} `;
    kept = end;
  }

  return visible + html.slice(kept);
};

// For storing as plain text only. The result is never rendered as HTML.
export const htmlToText = (html: string) =>
  decodeEntities(
    withoutHidden(html.slice(0, MAX_HTML_CHARACTERS))
      .replace(/<\/(p|div|li|h[1-6]|ul|ol|tr)\s*>|<br\s*\/?>/gi, '\n')
      .replace(/<[^<>]*>/g, ' '),
  );

export const toIsoDate = (value: unknown): string | undefined => {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
};
