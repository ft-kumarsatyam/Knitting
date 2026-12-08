import { html, marked, type SafeHtml } from './html.ts';

/**
 * The CRM's drafting step (knitting-app/src/ai/draft.ts) starts a draft's evidence text
 * with a "Check before approving:" section: the "written by AI" line and the warnings,
 * one "- " line each. This only shows those lines near Approve and Send (T27).
 *
 * The text is CRM data, not instructions: it is escaped, hidden characters are marked,
 * and it decides nothing. Approval, Send and every check ignore it.
 */
const HEADER = 'Check before approving:';
const MAX_ITEMS = 10;
const MAX_CHARS = 600;

const shorten = (text: string): string => {
  const chars = Array.from(text);

  return chars.length > MAX_CHARS ? `${chars.slice(0, MAX_CHARS).join('')}…` : text;
};

// The fact check's lines (knitting-app/src/ai/fact-lines.ts). A result ends with "[text xxxxxxxx]", a
// reference of the subject and body it was made for. The sender computes the same reference from the
// text it shows: a result for other text is shown as out of date, never as current (review finding L1).
const FACT = 'Fact check: ';
const FACT_DETAILS = ['Not backed: ', 'Not checked: ', 'Word check: '];
export const FACT_STALE = 'Fact check: out of date. The text changed after it ran. Run it again before you approve.';
/** Lines that do not depend on the text: "not run", "out of date" and "did not finish". */
const FACT_FIXED = new Set([
  'Fact check: not run for this text.',
  FACT_STALE,
  'Fact check: did not finish, so nothing is confirmed. Run it again.',
]);
const FACT_REF = /\s*\[text ([0-9a-f]{8})\]$/;

/**
 * The same reference as textRef in knitting-app/src/ai/fact-lines.ts (FNV-1a over the trimmed subject on
 * one line and the trimmed body with \n line endings). It notices a change of text; it is not a security
 * measure. A test compares the two.
 */
export const textRef = (subject: string, body: string): string => {
  const text = `${subject.replace(/[\r\n]+/g, ' ').trim()}\n${body.replace(/\r\n?/g, '\n').trim()}`;
  let hash = 0x811c9dc5;

  for (let at = 0; at < text.length; at += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193) >>> 0;
  }

  return hash.toString(16).padStart(8, '0');
};

export type ShownText = { subject: string; body: string };

const rawItems = (evidence: string | null | undefined): string[] => {
  const lines = (evidence ?? '').split('\n');

  if (lines[0] !== HEADER) return [];
  const items: string[] = [];

  for (const line of lines.slice(1)) {
    if (!line.startsWith('- ')) break;
    items.push(line.slice(2));
  }

  return items;
};

/** True when the evidence carries a fact check result that was made for other text than `text`. */
export const factCheckIsStale = (evidence: string | null | undefined, text: ShownText): boolean => {
  const line = rawItems(evidence).find((item) => item.startsWith(FACT));

  if (!line || FACT_FIXED.has(line)) return false;

  return FACT_REF.exec(line)?.[1] !== textRef(text.subject, text.body);
};

/**
 * The "- " lines directly under the header at the very start of the evidence; empty if there are none.
 * Given the text on screen, a fact check result made for other text becomes the "out of date" line and
 * its old details are left out.
 */
export const aiCheckItems = (evidence: string | null | undefined, text?: ShownText): string[] => {
  const items = rawItems(evidence);

  if (!text || !factCheckIsStale(evidence, text)) return items;

  return items
    .filter((item) => !FACT_DETAILS.some((prefix) => item.startsWith(prefix)))
    .map((item) => (item.startsWith(FACT) ? FACT_STALE : item));
};

/** A warning callout with the lines, or nothing when the draft has none. */
export const aiCheckNotice = (evidence: string | null | undefined, text?: ShownText): SafeHtml => {
  const items = aiCheckItems(evidence, text);

  if (items.length === 0) return html``;
  const shown = items.slice(0, MAX_ITEMS);
  const more = items.length - shown.length;

  return html`<section class="callout warning ai-check" aria-label="Check before approving">
    <span class="title"><span aria-hidden="true">⚠ </span>Check before approving</span>
    <ul>${shown.map((item) => html`<li>${marked(shorten(item))}</li>`)}</ul>
    ${more > 0 ? html`<p class="small">${more} more under Evidence on the review page.</p>` : ''}
  </section>`;
};
