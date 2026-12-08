import { aiCheckNotice } from '../ai-check.ts';
import { verificationWord } from '../format.ts';
import { html, verbatim, type SafeHtml } from '../html.ts';
import { guardedSubmit, hiddenCsrf, page, type Shell, type Tone } from './layout.ts';
import { attachmentSummary, bodyWithMarkers, type AttachmentView } from './review.ts';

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
  /** The approved PDF that goes with it, or null. */
  attachment: AttachmentView | null;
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
      ${m.attachment
        ? html`<dl class="kv">
            <dt>Attachment</dt><dd><strong>${m.attachment.filename}</strong> · ${m.attachment.sizeText}
              ${m.shell.embedded ? html`<a href="${m.attachment.href}">Open the PDF</a>` : html`<a href="${m.attachment.href}" target="_blank" rel="noopener">Open the PDF ↗</a>`}</dd>
            <dt>SHA-256</dt><dd><code class="hash">${m.attachment.sha256}</code></dd>
          </dl>`
        : html`<p class="small tertiary">No attachment.</p>`}
    </section>
    <section class="callout"><span class="title">Limits</span>
      This uses 1 of your 400 emails for ${m.monthLabel}.
      After sending: ${m.usedAfter} used, ${m.leftAfter} left. Today: ${m.todayAfter} of ${m.pace}.
    </section>
    ${aiCheckNotice(m.evidence, m)}
    ${m.warnings.length ? html`<section><h2>Before you send:</h2><ul>${m.warnings.map((w) => html`<li>${w}</li>`)}</ul></section>` : ''}
    ${m.blocker
      ? html`<div class="callout warning" role="alert"><span class="title">Something changed since you opened this page: ${m.blocker.replace(/\.$/, '')}. Nothing was sent.</span></div>
        <div class="actions"><a class="button" href="/messages/${m.id}">Back to review</a></div>`
      : html`<p class="tertiary small">Knitting checks everything again when you press Send now. Gmail is asked once and never retried automatically.</p>
        <form method="post" action="/messages/${m.id}/send">${hiddenCsrf(m.shell.csrf)}
          <input type="hidden" name="approvalId" value="${m.approvalId}">
          <input type="hidden" name="contentHash" value="${m.contentHash}">
          <input type="hidden" name="idempotencyKey" value="${m.idempotencyKey}">
          <dl class="kv approve-what">
            <dt>To</dt><dd id="send-to">${bodyWithMarkers(m.to)}</dd>
            <dt>Subject</dt><dd id="send-subject">${m.subject === '' ? html`<span class="tertiary">No subject</span>` : bodyWithMarkers(m.subject)}</dd>
            <dt>Attachment</dt><dd id="send-attachment">${attachmentSummary(m.attachment)}</dd>
          </dl>
          <div class="actions">${guardedSubmit(m.shell, html`Send now to ${bodyWithMarkers(m.to)}`, 'accent', { arm: true, wrap: true, needs: ['send-to', 'send-subject', 'send-attachment'] })}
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
  submitTone: Tone;
  backHref: string;
  backLabel: string;
  backFirst?: boolean;
  fields?: SafeHtml;
  /** Turn sending on (review finding M3): ignore a press that comes too soon after the page opened. */
  arm?: boolean;
};

export const confirmPage = (m: ConfirmModel): string => {
  const back = html`<a class="button" href="${m.backHref}">${m.backLabel}</a>`;
  // Inside the frame the button also needs its question visible (review finding M1).
  const submit = guardedSubmit(m.shell, m.submitLabel, m.submitTone, { arm: m.arm, needs: ['confirm-title'] });

  return page(
    m.shell,
    html`<h1 id="confirm-title">${m.title}</h1><p>${m.text}</p>
    <form method="post" action="${m.action}">${hiddenCsrf(m.shell.csrf)}
      ${Object.entries(m.hidden).map(([name, value]) => html`<input type="hidden" name="${name}" value="${verbatim(value)}">`)}
      ${m.fields ?? ''}
      <div class="actions">${m.backFirst ? html`${back}${submit}` : html`${submit}${back}`}</div>
    </form>`,
  );
};
