import { aiCheckNotice } from '../ai-check.ts';
import { verificationWord } from '../format.ts';
import { html, verbatim, type SafeHtml } from '../html.ts';
import { hiddenCsrf, page, type Shell } from './layout.ts';
import { bodyWithMarkers } from './review.ts';

export type SendConfirmModel = {
  shell: Shell;
  id: string;
  to: string;
  verification: string;
  from: string;
  subject: string;
  body: string;
  monthLabel: string;
  usedAfter: number;
  leftAfter: number;
  todayAfter: number;
  pace: number;
  warnings: string[];
  blocker: string | null;
  approvalId: string;
  contentHash: string;
  idempotencyKey: string;
  /** The draft's evidence text, only for its "Check before approving" lines (T27). Decides nothing. */
  evidence?: string | null;
};

export const sendConfirmPage = (m: SendConfirmModel): string => {
  const verification = verificationWord(m.verification);

  return page(
    m.shell,
    html`<h1 tabindex="-1" id="confirm-h">Send this email?</h1>
    <section class="card">
      <dl class="kv message-head">
        <dt>To</dt><dd>${bodyWithMarkers(m.to)} <span class="tag ${verification.color}"><span aria-hidden="true">${verification.glyph}</span> ${verification.word}</span></dd>
        <dt>From</dt><dd>${bodyWithMarkers(m.from)}</dd>
        <dt>Subject</dt><dd>${bodyWithMarkers(m.subject)}</dd>
      </dl>
      <pre class="body">${bodyWithMarkers(m.body)}</pre>
    </section>
    <section class="callout"><span class="title">Limits</span>
      This uses 1 of your 400 emails for ${m.monthLabel}.
      After sending: ${m.usedAfter} used, ${m.leftAfter} left. Today: ${m.todayAfter} of ${m.pace}.
    </section>
    ${aiCheckNotice(m.evidence)}
    ${m.warnings.length ? html`<section><h2>Before you send:</h2><ul>${m.warnings.map((w) => html`<li>${w}</li>`)}</ul></section>` : ''}
    ${m.blocker
      ? html`<div class="callout warning" role="alert"><span class="title">Something changed since you opened this page: ${m.blocker.replace(/\.$/, '')}. Nothing was sent.</span></div>
        <div class="actions"><a class="button" href="/messages/${m.id}">Back to review</a></div>`
      : html`<p class="tertiary small">Knitting checks everything again when you press Send now. Gmail is asked once and never retried automatically.</p>
        <form method="post" action="/messages/${m.id}/send">${hiddenCsrf(m.shell.csrf)}
          <input type="hidden" name="approvalId" value="${m.approvalId}">
          <input type="hidden" name="contentHash" value="${m.contentHash}">
          <input type="hidden" name="idempotencyKey" value="${m.idempotencyKey}">
          <div class="actions"><button class="button accent" type="submit">Send now</button>
          <a class="button" href="/messages/${m.id}">Back to review</a></div>
        </form>`}`,
  );
};

/** Generic confirmation page: title, text, optional fields, a POST with fixed hidden values. */
export type ConfirmModel = {
  shell: Shell;
  title: string;
  text: string;
  action: string;
  hidden: Record<string, string>;
  submitLabel: string;
  submitTone: 'accent' | 'danger' | 'outline';
  backHref: string;
  backLabel: string;
  backFirst?: boolean;
  fields?: SafeHtml;
};

export const confirmPage = (m: ConfirmModel): string => {
  const back = html`<a class="button" href="${m.backHref}">${m.backLabel}</a>`;
  const submit = html`<button class="button ${m.submitTone === 'outline' ? '' : m.submitTone}" type="submit">${m.submitLabel}</button>`;

  return page(
    m.shell,
    html`<h1>${m.title}</h1><p>${m.text}</p>
    <form method="post" action="${m.action}">${hiddenCsrf(m.shell.csrf)}
      ${Object.entries(m.hidden).map(([name, value]) => html`<input type="hidden" name="${name}" value="${verbatim(value)}">`)}
      ${m.fields ?? ''}
      <div class="actions">${m.backFirst ? html`${back}${submit}` : html`${submit}${back}`}</div>
    </form>`,
  );
};
