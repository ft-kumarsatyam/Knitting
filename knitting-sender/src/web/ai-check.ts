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

/** The "- " lines directly under the header at the very start of the evidence; empty if there are none. */
export const aiCheckItems = (evidence: string | null | undefined): string[] => {
  const lines = (evidence ?? '').split('\n');

  if (lines[0] !== HEADER) return [];
  const items: string[] = [];

  for (const line of lines.slice(1)) {
    if (!line.startsWith('- ')) break;
    items.push(line.slice(2));
  }

  return items;
};

/** A warning callout with the lines, or nothing when the draft has none. */
export const aiCheckNotice = (evidence: string | null | undefined): SafeHtml => {
  const items = aiCheckItems(evidence);

  if (items.length === 0) return html``;
  const shown = items.slice(0, MAX_ITEMS);
  const more = items.length - shown.length;

  return html`<section class="callout warning ai-check" aria-label="Check before approving">
    <span class="title"><span aria-hidden="true">⚠ </span>Check before approving</span>
    <ul>${shown.map((item) => html`<li>${marked(shorten(item))}</li>`)}</ul>
    ${more > 0 ? html`<p class="small">${more} more under Evidence on the review page.</p>` : ''}
  </section>`;
};
