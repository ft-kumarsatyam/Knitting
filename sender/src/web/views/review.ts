import type { MessageStatus } from '../../core/states.ts';
import { aiCheckNotice, factCheckIsStale } from '../ai-check.ts';
import { STATUS_WORDS, verificationWord } from '../format.ts';
import { html, marked, type SafeHtml } from '../html.ts';
import { guardedSubmit, hiddenCsrf, page, statusTag, type Banner, type Shell } from './layout.ts';

export type CheckResult = 'ok' | 'warning' | 'blocked' | 'not_checked';
export type Check = { label: string; result: CheckResult; text: string; link?: { href: string; label: string } };

export type Limits = {
  monthLabel: string;
  used: number;
  left: number;
  waiting: number;
  todayUsed: number;
  pace: number;
  todayLeft: number;
  nextMonth: string;
};

export type UnknownInfo = {
  attemptAt: string;
  reason: string;
  /** The sender stopped after the reservation and before calling Gmail: Gmail was never asked. */
  gmailNotAsked: boolean;
  from: string;
  to: string;
  subject: string;
  windowText: string;
  minutes: number;
  waitUntil: string | null;
  /** Gmail answered later with this id: it accepted the email, so "It was not sent" is not offered. */
  gmailMessageId: string | null;
  gmailLink: string | null;
  fakeLogPath: string | null;
};

/** The PDF attached in the sender, as shown before approval (blueprint 11.2). */
export type AttachmentView = { filename: string; sizeText: string; sha256: string; href: string };

export type Step2 =
  | { kind: 'approve_first' }
  | { kind: 'send'; enabled: boolean; blockers: string[] }
  | { kind: 'text'; text: string; reload?: boolean }
  | { kind: 'unknown' }
  | { kind: 'hidden' };

export type ReviewModel = {
  shell: Shell;
  notice: string | null;
  banners: Banner[];
  id: string;
  title: string;
  subtitle: string[];
  status: MessageStatus;
  from: string;
  to: string;
  verification: string;
  verificationNote: string;
  subject: string;
  body: string;
  links: string[];
  words: number;
  editUrl: string;
  contentHash: string;
  attachment: AttachmentView | null;
  /** Attach, replace and remove are offered (before sending only). `withdraws`: the email is approved, so a change withdraws that. */
  attachmentForm: { withdraws: boolean } | null;
  /** The owner's resume folder (RESUME_FOLDER), newest first, or null when it is off or the file cannot change any more. */
  resumePicker?: { unreadable: boolean; options: { name: string; label: string }[] } | null;
  step1: { text: string; approve: boolean; approveDisabledReason: string | null };
  step2: Step2;
  checks: Check[];
  checkedAt: string;
  limits: Limits;
  more: { reject: boolean; cancel: boolean; reply: boolean; bounce: boolean };
  unknown: UnknownInfo | null;
  approvedVersion: { subject: string; body: string } | null;
  factsUsed: string | null;
  evidence: string | null;
  history: { at: string; actor: string; text: string }[];
  technical: [label: string, value: string][];
};

const GLYPH: Record<CheckResult, string> = { ok: '✓', warning: '!', blocked: '✕', not_checked: '–' };
const WORD: Record<CheckResult, string> = { ok: 'OK', warning: 'Warning', blocked: 'Blocked', not_checked: 'Not checked' };
const ORDER: Record<CheckResult, number> = { blocked: 0, warning: 1, ok: 2, not_checked: 3 };

const linkDomain = (link: string): string => {
  try {
    return new URL(link).hostname;
  } catch {
    return '';
  }
};

// Hidden characters shown as visible markers so bidi controls cannot reorder the text on screen (DESIGN_SPEC 1.3).
export const bodyWithMarkers = marked;

const checksBlock = (checks: Check[], checkedAt: string): SafeHtml => {
  const sorted = [...checks].sort((a, b) => ORDER[a.result] - ORDER[b.result]);
  const ok = checks.filter((c) => c.result === 'ok').length;
  const warnings = checks.filter((c) => c.result === 'warning').length;
  const blocked = checks.filter((c) => c.result === 'blocked').length;
  const summary = [`${ok} OK`, warnings ? `${warnings} warning${warnings > 1 ? 's' : ''}` : '', blocked ? `${blocked} blocked` : '']
    .filter(Boolean)
    .join(' · ');

  return html`<section class="checks-block" aria-labelledby="checks-h">
    <div class="title-row"><h2 id="checks-h">Checks</h2><span class="small secondary">${summary}</span></div>
    <ul class="checks">
      ${sorted.map(
        (check) => html`<li class="${check.result === 'blocked' ? 'blocked' : check.result === 'warning' ? 'warning' : ''}">
          <span aria-hidden="true">${GLYPH[check.result]}</span>
          <span>${check.label}: <strong>${WORD[check.result]}</strong> <span class="secondary">${check.text}</span>
          ${check.link ? html` <a href="${check.link.href}">${check.link.label}</a>` : ''}</span>
        </li>`,
      )}
    </ul>
    <p class="tertiary small">Checked at ${checkedAt} IST. Checked again when you press Send.</p>
  </section>`;
};

const limitsBlock = (l: Limits): SafeHtml => html`<section class="limits-block" aria-labelledby="limits-h">
  <h2 id="limits-h">Limits</h2>
  ${l.left === 0
    ? html`<p>Limit reached: 400 of 400 used. Sending resumes on ${l.nextMonth}.</p>`
    : html`<p>${l.monthLabel} (IST) · ${l.used} of 400 used · ${l.left} left</p>`}
  <meter min="0" max="400" value="${l.used}" aria-label="Monthly limit used"></meter>
  ${l.waiting > 0 ? html`<p class="tertiary small">Includes ${l.waiting} waiting for a result.</p>` : ''}
  <p>Today: ${l.todayUsed} of ${l.pace} · ${l.todayLeft} left</p>
</section>`;

const unknownBanner = (u: UnknownInfo, m: ReviewModel): Banner => ({
  tone: 'warning',
  role: 'alert',
  title: 'Send result unknown. Check Gmail before doing anything else.',
  extra: html`${u.gmailNotAsked
      ? html`<p>Knitting started sending this email on ${u.attemptAt}, then stopped before asking Gmail. Gmail was never asked to send it, so it should not be in Sent.</p>
    <p>It still counts against this month's limit until you choose It was not sent, and it cannot be sent again from here.</p>`
      : html`<p>Knitting asked Gmail to send this email on ${u.attemptAt} and did not get a clear answer: ${u.reason}.</p>
    <p>It may have been sent. It still counts against this month's limit, and it cannot be sent again from here.</p>`}
    <p><strong>What to check</strong></p>
    <ol>
      <li>Open the Sent folder of ${u.from} in Gmail.
        ${u.gmailLink
          ? html`<a href="${u.gmailLink}" target="_blank" rel="noopener noreferrer">Open Gmail Sent ↗</a>`
          : html`In test mode, look in the fake Gmail log: <code>${u.fakeLogPath ?? ''}</code>`}</li>
      <li>Look for an email to ${marked(u.to)} with the subject “${marked(u.subject)}”, sent ${u.windowText}.</li>
      ${u.gmailMessageId
        ? html`<li>Gmail answered later with message id <code>${u.gmailMessageId}</code>: it accepted this email, so It was not sent is not offered. Find it in Sent, then choose It was sent.</li>`
        : html`<li>Found it? Choose It was sent. Not there? Choose It was not sent.</li>`}
      <li>Not sure? Leave it. Nothing happens until you decide.</li>
    </ol>
    <div class="actions">
      <a class="button" href="/messages/${m.id}/resolve?outcome=sent">It was sent</a>
      ${u.gmailMessageId ? '' : html`<a class="button" href="/messages/${m.id}/resolve?outcome=failed">It was not sent</a>`}
    </div>
    ${u.waitUntil && !u.gmailMessageId && !u.gmailNotAsked
      ? html`<p class="small">It has been ${u.minutes} minutes. Gmail can take a few minutes to show a sent email. If you can, wait until ${u.waitUntil} IST before choosing It was not sent.</p>`
      : ''}`,
});

const step2Block = (m: ReviewModel): SafeHtml => {
  const s = m.step2;

  switch (s.kind) {
    case 'hidden':
      return html``;
    case 'unknown':
      return html`<div class="step step-send"><span class="label">Step 2 · Send</span><p>Result unknown. See the steps above.</p></div>`;
    case 'approve_first':
      return html`<div class="step step-send"><span class="label">Step 2 · Send</span>
        <button class="button" type="button" disabled>Send approved email</button><p class="small tertiary">Approve first.</p></div>`;
    case 'text':
      return html`<div class="step step-send"><span class="label">Step 2 · Send</span><p>${s.text}</p>${s.reload ? html`<a href="/messages/${m.id}">Check again</a>` : ''}</div>`;
    case 'send':
      return html`<div class="step step-send"><span class="label">Step 2 · Send</span>
        <p class="small secondary">Sends once, after a last check.</p>
        ${s.enabled
          ? html`<a class="button accent" href="/messages/${m.id}/send">Send approved email</a>`
          : html`<button class="button" type="button" disabled>Send approved email</button>
            <p class="small">Send is not possible yet:</p>
            <ul class="blockers small">${s.blockers.map((b) => html`<li>${b}</li>`)}</ul>`}
      </div>`;
  }
};

/**
 * What Approve approves, right beside the button (review finding M1): whatever part of the page shows the
 * button also shows the recipient and subject. Inside the frame the button stays off unless both are
 * fully visible too, so a CRM page cannot crop the frame down to the button alone.
 */
const approveWhat = (m: ReviewModel): SafeHtml => html`<dl class="kv approve-what">
  <dt>To</dt><dd id="approve-to">${marked(m.to)}</dd>
  <dt>Subject</dt><dd id="approve-subject">${m.subject === '' ? html`<span class="tertiary">No subject</span>` : bodyWithMarkers(m.subject)}</dd>
  <dt>Attachment</dt><dd id="approve-attachment">${attachmentSummary(m.attachment)}</dd>
</dl>`;

/** "Firstname-Lastname.pdf · 184 KB (188416 bytes)" or "None", for the summaries beside Approve and Send now. */
export const attachmentSummary = (file: AttachmentView | null): string => (file ? `${file.filename} · ${file.sizeText}` : 'None');

/** Pick one of the PDFs in the resume folder. It is attached like an upload: checked again, and part of the approval. */
const resumePicker = (m: ReviewModel, picker: NonNullable<ReviewModel['resumePicker']>): SafeHtml =>
  picker.unreadable
    ? html`<p class="small tertiary">The resume folder cannot be read. Check RESUME_FOLDER in the sender's settings.</p>`
    : picker.options.length === 0
      ? html`<p class="small tertiary">The resume folder has no PDF the sender can accept (a safe name, a plain file, at most 2 MB).</p>`
      : html`<form method="post" action="/messages/${m.id}/attachment/from-folder">${hiddenCsrf(m.shell.csrf)}
          <input type="hidden" name="contentHash" value="${m.contentHash}">
          <div class="field"><label for="resume-pick">Or pick one from your resume folder</label>
            <select id="resume-pick" name="name" required>
              ${picker.options.map((option) => html`<option value="${option.name}">${option.label}</option>`)}
            </select></div>
          ${guardedSubmit(m.shell, 'Attach this PDF', 'outline')}
        </form>`;

/** What will be attached, before approval: the exact name, size, full SHA-256 and a way to open it. */
const attachmentBlock = (m: ReviewModel): SafeHtml => {
  const file = m.attachment;
  const form = m.attachmentForm;
  // Inside the CRM frame the PDF opens in the frame itself, where the frame's own session counts.
  const open = file
    ? m.shell.embedded
      ? html`<a href="${file.href}">Open the PDF</a>`
      : html`<a href="${file.href}" target="_blank" rel="noopener">Open the PDF ↗</a>`
    : '';

  return html`<section class="attachment" aria-labelledby="attachment-h">
    <h3 class="label-heading" id="attachment-h">Attachment</h3>
    ${file
      ? html`<dl class="kv">
          <dt>File</dt><dd><strong>${file.filename}</strong></dd>
          <dt>Size</dt><dd>${file.sizeText}</dd>
          <dt>SHA-256</dt><dd><code class="hash">${file.sha256}</code></dd>
        </dl>
        <p>${open} · <a href="${file.href}?download=1">Download</a></p>
        <p class="small tertiary">Kept in the sender only. Your approval covers this exact file, and it is checked again when you press Send.</p>`
      : html`<p class="tertiary">No file attached.</p>`}
    ${form
      ? html`<form method="post" action="/messages/${m.id}/attachment" enctype="multipart/form-data">${hiddenCsrf(m.shell.csrf)}
          <input type="hidden" name="contentHash" value="${m.contentHash}">
          <div class="field"><label for="attachment-file">${file ? 'Replace with another PDF' : 'Attach a PDF (for example your resume)'}</label>
            <input id="attachment-file" name="file" type="file" accept="application/pdf,.pdf" required></div>
          ${guardedSubmit(m.shell, file ? 'Replace PDF' : 'Attach PDF', 'outline')}
        </form>
        ${m.resumePicker ? resumePicker(m, m.resumePicker) : ''}
        ${file
          ? html`<form method="post" action="/messages/${m.id}/attachment/remove">${hiddenCsrf(m.shell.csrf)}
              <input type="hidden" name="contentHash" value="${m.contentHash}">
              ${guardedSubmit(m.shell, 'Remove PDF', 'outline')}
            </form>`
          : ''}
        ${form.withdraws ? html`<p class="small">This email is approved. Changing the file withdraws your approval, and you approve again.</p>` : ''}
        <p class="small tertiary">One PDF, at most 2 MB, named with letters, digits, spaces, dots, dashes, underscores or brackets.</p>`
      : ''}
  </section>`;
};

const approveLabel = (m: ReviewModel): SafeHtml => html`Approve this version for ${marked(m.to)}`;

export const reviewPage = (m: ReviewModel): string => {
  const status = STATUS_WORDS[m.status];
  const verification = verificationWord(m.verification);
  const banners = m.unknown ? [unknownBanner(m.unknown, m), ...m.banners] : m.banners;

  if (m.approvedVersion) {
    const index = banners.findIndex((b) => b.title === 'This draft changed after you approved it.');

    if (index >= 0) {
      banners[index] = {
        ...banners[index]!,
        extra: html`<details><summary>Show the version you approved</summary>
          <p><strong>${bodyWithMarkers(m.approvedVersion.subject)}</strong></p><pre class="body">${bodyWithMarkers(m.approvedVersion.body)}</pre></details>`,
      };
    }
  }

  const body = html`
  <div class="title-row">
    <div><h1>${marked(m.title)}</h1><p class="small tertiary">${marked(m.subtitle.join(' · '))}</p></div>
    ${statusTag(status.word, status.glyph, status.color)}
  </div>
  <div class="columns">
    <section class="card" id="email" aria-label="Email">
      <dl class="kv message-head">
        <dt>From</dt><dd>${marked(m.from)}</dd>
        <dt>To</dt><dd>${marked(m.to)} <span class="tag ${verification.color}"><span aria-hidden="true">${verification.glyph}</span> ${verification.word}</span>
          <div class="small tertiary">${marked(m.verificationNote)}</div></dd>
        <dt>Subject</dt><dd>${m.subject === '' ? html`<span class="tertiary">No subject</span>` : bodyWithMarkers(m.subject)}</dd>
      </dl>
      <pre class="body">${bodyWithMarkers(m.body)}</pre>
      ${attachmentBlock(m)}
      ${m.links.length
        ? html`<h3 class="label-heading">Links in this message (${m.links.length})</h3>
          <ul class="links">${m.links.map((link) => html`<li><span class="secondary">${linkDomain(link)}</span> <code>${link}</code></li>`)}</ul>`
        : ''}
      <p class="small tertiary card-footer">${m.words} words · <a href="${m.editUrl}" target="_blank" rel="noopener noreferrer">Edit in Knitting ↗</a></p>
    </section>
    <aside class="card decision" aria-label="Decision">
      ${aiCheckNotice(m.evidence, m)}<div class="step step-approve"><span class="label">Step 1 · Approve</span>
        <p>${m.step1.text}</p>
        ${m.step1.approve
          ? html`<form method="post" action="/messages/${m.id}/approve">${hiddenCsrf(m.shell.csrf)}
              <input type="hidden" name="contentHash" value="${m.contentHash}">
              ${approveWhat(m)}
              ${m.step1.approveDisabledReason
                ? html`<button class="button accent wrap" type="submit" disabled>${approveLabel(m)}</button>`
                : guardedSubmit(m.shell, approveLabel(m), 'accent', { arm: true, wrap: true, needs: ['approve-to', 'approve-subject', 'approve-attachment'] })}
            </form>
            ${m.step1.approveDisabledReason ? html`<p class="small">${m.step1.approveDisabledReason}</p>` : ''}`
          : ''}
      </div>
      ${step2Block(m)}
      ${checksBlock(m.checks, m.checkedAt)}
      ${limitsBlock(m.limits)}
      ${m.more.reject || m.more.cancel || m.more.reply || m.more.bounce
        ? html`<details class="more"><summary>More actions</summary>
          ${m.more.reject
            ? html`<form method="post" action="/messages/${m.id}/reject">${hiddenCsrf(m.shell.csrf)}
                <input type="hidden" name="contentHash" value="${m.contentHash}">
                <div class="field"><label for="reason">Reason (optional)</label>
                <textarea id="reason" name="reason" rows="2" placeholder="Too generic; the job is closed"></textarea></div>
                ${guardedSubmit(m.shell, 'Reject draft', 'outline')}</form>`
            : ''}
          ${m.more.cancel ? html`<p><a class="button danger" href="/messages/${m.id}/cancel">Cancel message</a></p>` : ''}
          ${m.more.reply || m.more.bounce
            ? html`<div class="actions"><a class="button" href="/messages/${m.id}/outcome?kind=replied">Record reply</a>
              <a class="button" href="/messages/${m.id}/outcome?kind=bounced">Record bounce</a></div>`
            : ''}
        </details>`
        : ''}
    </aside>
  </div>
  <section><h2>Evidence and facts used</h2>
    <h3 class="label-heading">Facts from your profile</h3>
    <p>${m.factsUsed ? html`<span class="prewrap">${marked(m.factsUsed)}</span>` : html`<span class="tertiary">No profile facts recorded. This draft was written by hand.</span>`}</p>
    <h3 class="label-heading">Evidence</h3>
    ${m.evidence && factCheckIsStale(m.evidence, m)
      ? html`<p class="small warning-text">The fact check line below was made for different text, so it is out of date. Run the fact check again in Knitting before you approve.</p>`
      : ''}
    <p>${m.evidence ? html`<span class="prewrap">${marked(m.evidence)}</span>` : html`<span class="tertiary">No evidence attached. Check the email makes no claim you cannot back up.</span>`}</p>
  </section>
  <section><h2>History</h2>
    <ol class="timeline">${m.history.map((e) => html`<li><time>${e.at}</time>${e.actor} · ${e.text}</li>`)}</ol>
  </section>
  <details><summary>Technical details</summary>
    <dl class="kv">${m.technical.map(([label, value]) => html`<dt>${label}</dt><dd><code>${value}</code></dd>`)}</dl>
  </details>`;

  return page(m.shell, body, { notice: m.notice, banners, skipTarget: 'email' });
};
