import { markHiddenText, splitHidden } from './hidden.ts';

/**
 * Auto-escaping HTML templates. Every interpolated value is escaped unless it
 * is itself an `html` fragment or wrapped in `raw` (for trusted constants only).
 * Hidden characters (see hidden.ts) in an interpolated value are shown as
 * visible markers, in text and attributes alike, so no page can forget (T12).
 */
export class SafeHtml {
  readonly value: string;

  constructor(value: string) {
    this.value = value;
  }

  toString(): string {
    return this.value;
  }
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => ESCAPES[char]!);

export const raw = (trusted: string): SafeHtml => new SafeHtml(trusted);

type Value = SafeHtml | string | number | boolean | null | undefined | Value[];

const render = (value: Value): string => {
  if (value === null || value === undefined || value === false) return '';
  if (value instanceof SafeHtml) return value.value;
  if (Array.isArray(value)) return value.map(render).join('');

  return escapeHtml(markHiddenText(String(value)));
};

export const html = (strings: TemplateStringsArray, ...values: Value[]): SafeHtml =>
  new SafeHtml(strings.reduce((out, chunk, index) => out + chunk + (index < values.length ? render(values[index]!) : ''), ''));

/** Escaped but not marked: for form values that must come back exactly as sent. */
export const verbatim = (value: string): SafeHtml => new SafeHtml(escapeHtml(value));

/**
 * Draft and contact text with each hidden character as a styled marker, so bidi
 * controls cannot reorder the text on screen (DESIGN_SPEC 1.3). For element content.
 */
export const marked = (text: string): SafeHtml =>
  html`${splitHidden(text).map((part) => (part.hidden ? html`<span class="marker">${part.text}</span>` : part.text))}`;
