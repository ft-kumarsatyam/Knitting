/**
 * Auto-escaping HTML templates. Every interpolated value is escaped unless it
 * is itself an `html` fragment or wrapped in `raw` (for trusted constants only).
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

  return escapeHtml(String(value));
};

export const html = (strings: TemplateStringsArray, ...values: Value[]): SafeHtml =>
  new SafeHtml(strings.reduce((out, chunk, index) => out + chunk + (index < values.length ? render(values[index]!) : ''), ''));
