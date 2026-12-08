import { html } from '../html.ts';
import { bare, page, type Shell } from './layout.ts';

export type LoginModel = {
  loginCsrf: string;
  next: string;
  error?: 'wrong' | 'locked' | 'no_owner';
  lockedMinutes?: number;
  sessionEnded?: boolean;
};

export const loginPage = (m: LoginModel): string => {
  const error =
    m.error === 'wrong'
      ? 'Wrong password.'
      : m.error === 'locked'
        ? `Too many attempts. Try again in ${m.lockedMinutes} minute${m.lockedMinutes === 1 ? '' : 's'}.`
        : m.error === 'no_owner'
          ? 'No owner password is set yet. Run npm run set-password in the sender folder first.'
          : null;

  return bare(
    'Sign in',
    html`<h1>Knitting Sender</h1>
    <p class="secondary">Sign in to review and send email.</p>
    ${m.sessionEnded ? html`<div class="notice" role="status">Your session ended. Nothing was approved or sent. Sign in to continue.</div>` : ''}
    <form method="post" action="/login">
      <input type="hidden" name="login_csrf" value="${m.loginCsrf}">
      <input type="hidden" name="next" value="${m.next}">
      <div class="field">
        <label for="password">Password</label>
        <input id="password" name="password" type="password" autocomplete="current-password" autofocus required
          ${error ? html`aria-describedby="password-error"` : ''}>
        ${error ? html`<p id="password-error" class="error-text small"><span aria-hidden="true">⚠ </span>${error}</p>` : ''}
      </div>
      <button class="button accent full" type="submit" ${m.error === 'locked' ? html`disabled` : ''}>Sign in</button>
    </form>
    <p class="tertiary small">Forgot it? Set a new one from the command line (see OWNER_TASKS.md).</p>`,
  );
};

/** DESIGN_SPEC 2.6: a same-origin hop so the SameSite=Strict cookie is sent on the next request. Changes nothing. */
export const openingPage = (target: string): string =>
  bare(
    'Opening',
    html`<h1>Opening the draft…</h1>
    <p class="secondary">If nothing happens, continue below.</p>
    <a class="button accent" href="${target}">Continue</a>`,
    html`<meta http-equiv="refresh" content="0;url=${target}">`,
  );

/** Same-origin hop after Google's cross-site redirect, so the session cookie is sent. Changes nothing. */
export const finishingPage = (target: string): string =>
  bare(
    'Connecting Gmail',
    html`<h1>Finishing the Gmail connection…</h1>
    <p class="secondary">If nothing happens, continue below.</p>
    <a class="button accent" href="${target}">Continue</a>`,
    html`<meta http-equiv="refresh" content="0;url=${target}">`,
  );

export const messagePage = (shell: Shell, title: string, text: string, links: { href: string; label: string; newTab?: boolean }[] = []): string =>
  page(
    shell,
    html`<h1>${title}</h1><p class="secondary">${text}</p>
    <div class="actions">${links.map((link) =>
      link.newTab
        ? html`<a class="button" href="${link.href}" target="_blank" rel="noopener">${link.label}</a>`
        : html`<a class="button" href="${link.href}">${link.label}</a>`,
    )}</div>`,
  );

export const notFoundPage = (shell: Shell): string =>
  messagePage(shell, 'Email not found', 'It may have been deleted in Knitting, or the link is wrong.', [
    { href: '/', label: 'Back to approvals' },
  ]);

export const databaseErrorPage = (reference: string): string =>
  bare(
    'Error',
    html`<h1>The sender cannot read its database</h1>
    <p class="secondary">Nothing can be approved or sent right now. Your data has not changed.</p>
    <a class="button" href="">Try again</a>
    <p class="small">Error reference: <code>${reference}</code></p>`,
  );

export const forbiddenPage = (): string =>
  bare(
    'Session ended',
    html`<h1>Knitting Sender</h1>
    <div class="notice" role="status">Your session ended. Nothing was approved or sent. Sign in to continue.</div>
    <a class="button accent" href="/login">Sign in</a>`,
  );

export const badHostPage = (): string => 'Unknown host. Open the sender at http://127.0.0.1:3100.';
