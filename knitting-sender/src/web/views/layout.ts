import { html, raw, type SafeHtml } from '../html.ts';

export type Strip = {
  sendingEnabled: boolean;
  monthRemaining: number;
  todayRemaining: number;
  testMode: boolean;
  unknownCount: number;
};

export type Shell = {
  title: string;
  current: 'approvals' | 'controls' | 'suppression' | null;
  crumbs: { label: string; href?: string }[];
  csrf: string;
  strip: Strip;
  needsOwnerCount: number;
  crmUrl: string;
  /** Shown inside the CRM page (docs/SINGLE_SCREEN_DESIGN.md): no sidebar, guarded buttons, frame.js. */
  embedded?: boolean;
  /** This page's own address, for "do this in the sender's own tab" links. */
  path?: string;
  /**
   * When this page was shown, signed with the session's token (review finding M3). Approve, Send now and
   * Turn on carry it; the server ignores a press less than 1.5 seconds after it.
   */
  shown?: string;
};

export type Tone = 'accent' | 'danger' | 'outline';

const toneClass = (tone: Tone): string => (tone === 'outline' ? 'button' : `button ${tone}`);

/** Where "the sender's own tab" links point: this page at the sender's top level, never framed. */
const ownTabHref = (shell: Shell): string => shell.path ?? '/';

export type GuardOptions = {
  /**
   * Approve, Send now and Turn on (review finding M3): the form carries the time the page was shown, and the
   * button ignores clicks for a moment after the page opens (CSS). The server enforces the same delay.
   */
  arm?: boolean;
  /**
   * Inside the frame, ids of elements that must be fully visible together with the button, such as the
   * recipient and subject being approved (review finding M1). A cropped frame showing only the button
   * keeps it off.
   */
  needs?: string[];
  /** The label may be long (it names the recipient): let it wrap. */
  wrap?: boolean;
};

/**
 * A submit button that changes something. At the top level it is a plain button. Inside the CRM
 * frame it starts disabled; frame.js enables it only after the browser reports it, and every element in
 * `needs`, fully visible and uncovered for a moment (IntersectionObserver v2), and marks the post with
 * frame_guard. Without that check (other browsers, no script) it stays off and the sender-tab link is the way.
 */
export const guardedSubmit = (shell: Shell, label: string | SafeHtml, tone: Tone, options: GuardOptions = {}): SafeHtml => {
  const classes = `${toneClass(tone)}${options.wrap ? ' wrap' : ''}${options.arm ? ' arm' : ''}`;
  const shown = options.arm ? html`<input type="hidden" name="shown" value="${shell.shown ?? ''}">` : html``;
  const needs = options.needs?.length ? html` data-guard-needs="${options.needs.join(' ')}"` : html``;

  return shell.embedded
    ? html`${shown}<input type="hidden" name="frame_guard" value=""><button class="${classes}" type="submit" data-guard${needs} disabled>${label}</button>
      <p class="guard-note small" data-guard-note><span data-guard-text aria-live="polite">Inside Knitting, this button works only once the browser confirms nothing covers it.</span>
      <a href="${ownTabHref(shell)}" target="_blank" rel="noopener">Do this in the sender's own tab ↗</a></p>`
    : html`${shown}<button class="${classes}" type="submit">${label}</button>`;
};

/** A submit button that only stops or leaves (Stop all sending, Sign out): never guarded, so it is instant. */
export const plainSubmit = (label: string, tone: Tone, extraClass = ''): SafeHtml =>
  html`<button class="${toneClass(tone)}${extraClass ? ` ${extraClass}` : ''}" type="submit">${label}</button>`;

export type Banner = {
  tone: 'warning' | 'neutral';
  title: string;
  text?: string;
  role?: 'alert';
  extra?: SafeHtml;
};

export const statusTag = (word: string, glyph: string, color: string): SafeHtml =>
  html`<span class="tag ${color}"><span aria-hidden="true">${glyph}</span> ${word}</span>`;

const strip = (s: Strip): SafeHtml => html`<div class="strip">
  <a href="/controls">${s.sendingEnabled ? '▶ Sending on' : '❚❚ Sending off'}</a> ·
  <a href="/controls">${s.monthRemaining} left this month</a> ·
  <a href="/controls">${s.todayRemaining} left today</a>
  ${s.testMode ? html`<span class="tag"><span aria-hidden="true">⚗</span> Test mode</span>` : ''}
  ${s.unknownCount > 0 ? html`<a class="tag orange" href="/#unknown"><span aria-hidden="true">!</span> ${s.unknownCount} unknown</a>` : ''}
</div>`;

const banners = (items: Banner[]): SafeHtml => {
  const visible = items.slice(0, 3);
  const extra = items.slice(3);
  const one = (b: Banner) => html`<div class="callout ${b.tone === 'warning' ? 'warning' : ''}" ${b.role ? raw('role="alert"') : ''}>
    <span class="title">${b.tone === 'warning' ? html`<span aria-hidden="true">⚠ </span>` : ''}${b.title}</span>
    ${b.text ? html`<div>${b.text}</div>` : ''}${b.extra ?? ''}
  </div>`;

  return html`${visible.map(one)}${extra.length ? html`<details><summary>${extra.length} more notices</summary>${extra.map(one)}</details>` : ''}`;
};

const head = (title: string, extra: SafeHtml = html``): SafeHtml => html`<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Knitting Sender</title>
<link rel="stylesheet" href="/static/knitting-sender.css">
${extra}
</head>`;

const header = (shell: Shell): SafeHtml => html`<header class="header">
      <div class="crumbs">${shell.crumbs.map((crumb, index) => html`${index > 0 ? ' / ' : ''}${crumb.href ? html`<a href="${crumb.href}">${crumb.label}</a>` : crumb.label}`)}</div>
      ${strip(shell.strip)}
    </header>`;

const signOut = (shell: Shell, extraClass: string): SafeHtml =>
  html`<form method="post" action="/logout">${hiddenCsrf(shell.csrf)}${plainSubmit('Sign out', 'outline', extraClass)}</form>`;

/** Inside the CRM page: the CRM already shows its sidebar, so the sender shows a slim bar of its own. */
const embeddedNav = (shell: Shell): SafeHtml => html`<nav class="topnav" aria-label="Sender">
    <span class="topnav-brand">Sender <span class="tertiary">· its own sign-in</span></span>
    <a href="/" ${shell.current === 'approvals' ? raw('aria-current="page"') : ''}>Approvals${shell.needsOwnerCount > 0 ? html` <span class="badge">${shell.needsOwnerCount}</span>` : ''}</a>
    <a href="/controls" ${shell.current === 'controls' ? raw('aria-current="page"') : ''}>Sending controls</a>
    <a href="/suppression" ${shell.current === 'suppression' ? raw('aria-current="page"') : ''}>Suppression list</a>
    <span class="topnav-end">
      <a href="${ownTabHref(shell)}" target="_blank" rel="noopener">Open in its own tab <span aria-hidden="true">↗</span></a>
      ${signOut(shell, 'small-button')}
    </span>
  </nav>`;

export const page = (
  shell: Shell,
  body: SafeHtml,
  options: { notice?: string | null; banners?: Banner[]; skipTarget?: string } = {},
): string => {
  const main = html`<main id="main" class="content">
      ${options.notice ? html`<div id="result" class="notice" role="status">${options.notice}</div>` : ''}
      ${banners(options.banners ?? [])}
      ${body}
    </main>`;
  const skip = html`<a class="skip" href="#${options.skipTarget ?? 'main'}">${options.skipTarget === 'email' ? 'Skip to email' : 'Skip to content'}</a>`;

  if (shell.embedded) {
    return html`<!doctype html>
<html lang="en">
${head(shell.title)}
<body class="embedded">
${skip}
<div class="main">
  ${embeddedNav(shell)}
  ${header(shell)}
  ${main}
</div>
<script src="/static/frame.js"></script>
</body>
</html>`.toString();
  }

  return html`<!doctype html>
<html lang="en">
${head(shell.title)}
<body>
${skip}
<div class="frame">
  <nav class="sidebar" aria-label="Sender">
    <div class="brand"><span aria-hidden="true">✣</span> Knitting <span class="dot">· Sender</span></div>
    <a href="/" ${shell.current === 'approvals' ? raw('aria-current="page"') : ''}><span>Approvals</span>${shell.needsOwnerCount > 0 ? html`<span class="badge">${shell.needsOwnerCount}</span>` : ''}</a>
    <a href="/controls" ${shell.current === 'controls' ? raw('aria-current="page"') : ''}><span class="wide-label">Sending controls</span><span class="narrow-label">Controls</span></a>
    <a href="/suppression" ${shell.current === 'suppression' ? raw('aria-current="page"') : ''}><span class="wide-label">Suppression list</span><span class="narrow-label">Suppression</span></a>
    <div class="bottom">
      <a href="${shell.crmUrl}" target="_blank" rel="noopener noreferrer">Open Knitting <span aria-hidden="true">↗</span></a>
      <form method="post" action="/logout"><input type="hidden" name="csrf" value="${shell.csrf}"><button class="link" type="submit">Sign out</button></form>
    </div>
  </nav>
  <div class="main">
    ${header(shell)}
    ${main}
  </div>
</div>
</body>
</html>`.toString();
};

/** Pages shown without the shell (sign in, opening, errors before sign-in). */
export const bare = (title: string, body: SafeHtml, extraHead: SafeHtml = html``, script?: '/static/frame.js' | '/static/sign-in-window.js'): string =>
  html`<!doctype html>
<html lang="en">
${head(title, extraHead)}
<body>
<main class="signin"><div class="box">${body}</div></main>
${script ? html`<script src="${script}"></script>` : ''}
</body>
</html>`.toString();

export const hiddenCsrf = (csrf: string): SafeHtml => html`<input type="hidden" name="csrf" value="${csrf}">`;
