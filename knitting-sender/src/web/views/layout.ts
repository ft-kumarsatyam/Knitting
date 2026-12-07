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
};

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

export const page = (
  shell: Shell,
  body: SafeHtml,
  options: { notice?: string | null; banners?: Banner[]; skipTarget?: string } = {},
): string =>
  html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${shell.title} · Knitting Sender</title>
<link rel="stylesheet" href="/static/knitting-sender.css">
</head>
<body>
<a class="skip" href="#${options.skipTarget ?? 'main'}">${options.skipTarget === 'email' ? 'Skip to email' : 'Skip to content'}</a>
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
    <header class="header">
      <div class="crumbs">${shell.crumbs.map((crumb, index) => html`${index > 0 ? ' / ' : ''}${crumb.href ? html`<a href="${crumb.href}">${crumb.label}</a>` : crumb.label}`)}</div>
      ${strip(shell.strip)}
    </header>
    <main id="main" class="content">
      ${options.notice ? html`<div id="result" class="notice" role="status">${options.notice}</div>` : ''}
      ${banners(options.banners ?? [])}
      ${body}
    </main>
  </div>
</div>
</body>
</html>`.toString();

/** Pages shown without the shell (sign in, opening, errors before sign-in). */
export const bare = (title: string, body: SafeHtml, head: SafeHtml = html``): string =>
  html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Knitting Sender</title>
<link rel="stylesheet" href="/static/knitting-sender.css">
${head}
</head>
<body>
<main class="signin"><div class="box">${body}</div></main>
</body>
</html>`.toString();

export const hiddenCsrf = (csrf: string): SafeHtml => html`<input type="hidden" name="csrf" value="${csrf}">`;
