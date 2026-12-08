import { html } from '../html.ts';
import { bare } from './layout.ts';

// docs/SINGLE_SCREEN_DESIGN.md. The password is typed only in the sender's own window, where the
// address bar shows the sender, never inside the CRM page. The frame gets its own session by hand-over.

export type FramePromptModel = {
  /** sha256 of the frame's pairing secret; the secret itself stays in an HttpOnly cookie. */
  pairId: string;
  next: string;
  /** The hand-over finished but the browser did not keep the frame's cookie. */
  cookieBlocked?: boolean;
};

/** Inside the CRM frame, signed out. No password field here. */
export const framePromptPage = (m: FramePromptModel): string =>
  bare(
    'Sign in',
    html`<h1>Knitting Sender</h1>
    <p class="secondary">Approving and sending happen in the sender, which has its own password.</p>
    ${m.cookieBlocked
      ? html`<div class="callout warning" role="alert"><span class="title"><span aria-hidden="true">⚠ </span>This browser did not keep the sign-in inside Knitting.</span>
          It may block cookies inside embedded pages. Use the sender in its own tab instead.</div>`
      : ''}
    <a class="button accent full" href="/embed/sign-in?pair=${m.pairId}" target="knitting-sender-sign-in" data-sign-in-window>Sign in in the sender window</a>
    <p class="tertiary small">A small window opens at the sender's own address. Type the password there, never in a box on a Knitting page.</p>
    <form id="handoff-form" method="post" action="/embed/session" hidden>
      <input type="hidden" name="handoff" value="">
      <input type="hidden" name="next" value="${m.next}">
    </form>
    <p id="handoff-status" class="small" role="status"></p>
    <p class="small"><a href="/" target="_blank" rel="noopener">Open the sender in its own tab ↗</a></p>`,
    html``,
    '/static/frame.js',
  );

export type SignInWindowModel = {
  loginCsrf: string;
  pairId: string;
  crmOrigin: string;
  error?: 'wrong' | 'locked' | 'no_owner';
  lockedMinutes?: number;
};

/** The sender's own top-level window (never framed). */
export const signInWindowPage = (m: SignInWindowModel): string => {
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
    <p class="secondary">Sign in to use the sender inside Knitting at ${m.crmOrigin}.</p>
    <p class="tertiary small">Check the address bar shows the sender's address before you type the password.</p>
    <form method="post" action="/embed/sign-in">
      <input type="hidden" name="login_csrf" value="${m.loginCsrf}">
      <input type="hidden" name="pair" value="${m.pairId}">
      <div class="field">
        <label for="password">Password</label>
        <input id="password" name="password" type="password" autocomplete="current-password" autofocus required
          ${error ? html`aria-describedby="password-error"` : ''}>
        ${error ? html`<p id="password-error" class="error-text small"><span aria-hidden="true">⚠ </span>${error}</p>` : ''}
      </div>
      <button class="button accent full" type="submit" ${m.error === 'locked' ? html`disabled` : ''}>Sign in</button>
    </form>
    <p class="tertiary small">Forgot it? Set a new one from the command line (see OWNER_TASKS.md).</p>`,
    html``,
    '/static/sign-in-window.js',
  );
};

/** After sign-in: sign-in-window.js hands the one-time token to the frame (sender origin only) and closes. */
export const handoffPage = (token: string): string =>
  bare(
    'Signed in',
    html`<h1>Signed in</h1>
    <div id="handoff" data-handoff="${token}">
      <p id="handoff-text" class="secondary" role="status">Finishing the sign-in inside Knitting…</p>
    </div>
    <p class="tertiary small">If this window stays open, close it and go back to Knitting. If Knitting still asks you to sign in, press Sign in there again.</p>`,
    html``,
    '/static/sign-in-window.js',
  );

/** Signed in, loaded by the CRM page: a same-origin hop so the next request is the frame's own. Changes nothing. */
export const frameHopPage = (target: string): string =>
  bare(
    'Opening',
    html`<h1>Opening the sender…</h1>
    <p class="secondary">If nothing happens, continue below.</p>
    <a class="button accent" href="${target}">Continue</a>`,
    html`<meta http-equiv="refresh" content="0;url=${target}">`,
  );
