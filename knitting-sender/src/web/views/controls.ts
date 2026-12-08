import { SUPPRESSION_WORDS } from '../format.ts';
import { html, marked } from '../html.ts';
import { guardedSubmit, hiddenCsrf, page, plainSubmit, type Shell } from './layout.ts';

export type ControlsModel = {
  shell: Shell;
  notice: string | null;
  sendingEnabled: boolean;
  sendingSince: string | null;
  monthLabel: string;
  used: number;
  waiting: number;
  left: number;
  resets: string;
  dailyLimit: number;
  dailyMax: number;
  todayUsed: number;
  dailyInput: string;
  dailyError: string | null;
  gmail:
    | { mode: 'fake' }
    | { mode: 'google'; connected: { email: string; since: string } | null; canConnect: boolean; error: string | null };
};

export const controlsPage = (m: ControlsModel): string =>
  page(
    m.shell,
    html`<h1 class="page">Sending controls</h1>
    <div class="settings">
      <section aria-labelledby="sending-h">
        <h2 id="sending-h">Sending</h2>
        <p class="secondary">When off, nothing can be sent, even approved emails. A new install starts off.</p>
        ${m.sendingEnabled
          ? html`<p><span aria-hidden="true">✓</span> Sending is on${m.sendingSince ? ` since ${m.sendingSince}` : ''}</p>
            <form method="post" action="/controls/sending">${hiddenCsrf(m.shell.csrf)}<input type="hidden" name="enabled" value="false">
            ${plainSubmit('Stop all sending', 'outline')}</form>`
          : html`<p><span aria-hidden="true">✕</span> Sending is off</p>
            <p><a class="button accent" href="/controls/sending-on">Turn sending on</a></p>`}
      </section>
      <section aria-labelledby="limits-h">
        <h2 id="limits-h">Limits</h2>
        <p class="secondary">Counted in India time (IST). The monthly limit cannot be raised.</p>
        <dl class="kv">
          <dt>Monthly limit</dt><dd>400 per month</dd>
          <dt>This month</dt><dd>${m.monthLabel}: ${m.used} used · ${m.waiting} waiting for a result · ${m.left} left</dd>
          <dt>Resets</dt><dd>${m.resets} at 00:00 IST</dd>
        </dl>
        <form method="post" action="/controls/daily-limit">${hiddenCsrf(m.shell.csrf)}
          <div class="field"><label for="limit">Emails per day</label>
            <input id="limit" name="limit" type="number" min="1" max="${m.dailyMax}" step="1" value="${m.dailyInput}"
              aria-describedby="limit-help${m.dailyError ? ' limit-error' : ''}">
            <p id="limit-help" class="small tertiary">Lower is safer for deliverability. Today: ${m.todayUsed} used.</p>
            ${m.dailyError ? html`<p id="limit-error" class="small error-text">${m.dailyError}</p>` : ''}
          </div>
          ${guardedSubmit(m.shell, 'Save daily limit', 'outline')}
        </form>
      </section>
      <section aria-labelledby="gmail-h">
        <h2 id="gmail-h">Gmail</h2>
        ${m.gmail.mode === 'fake'
          ? html`<p><span aria-hidden="true">✓</span> Fake Gmail (test mode). Emails never leave this computer.</p>`
          : m.gmail.connected
            ? html`<p>Connected as ${m.gmail.connected.email} · permission: send only · since ${m.gmail.connected.since}</p>
              <p><a class="button danger" href="/controls/gmail/disconnect">Disconnect Gmail</a></p>`
            : html`<p>Not connected. Connecting a mailbox is an owner task (OWNER_TASKS.md).</p>
              ${m.gmail.canConnect
                ? m.shell.embedded
                  ? html`<p class="small">Google's sign-in cannot open inside Knitting. <a href="/controls" target="_blank" rel="noopener">Connect Gmail in the sender's own tab ↗</a></p>`
                  : html`<form method="post" action="/controls/gmail/connect">${hiddenCsrf(m.shell.csrf)}<button class="button" type="submit">Connect Gmail (send only)</button></form>`
                : ''}`}
        ${m.gmail.mode === 'google' && m.gmail.error ? html`<p class="error-text">${m.gmail.error}</p>` : ''}
      </section>
    </div>`,
    { notice: m.notice },
  );

export type SuppressionModel = {
  shell: Shell;
  notice: string | null;
  error: string | null;
  rows: { email: string; reason: string; added: string; source: string }[];
};

export const suppressionPage = (m: SuppressionModel): string =>
  page(
    m.shell,
    html`<div><h1 class="page">Suppression list</h1><p class="tertiary">These addresses are never sent to.</p></div>
    ${m.rows.length === 0
      ? html`<p class="empty">No suppressed addresses.</p>`
      : html`<table class="suppression"><thead><tr><th class="col-address">Address</th><th class="col-reason">Reason</th><th class="wide-only col-added">Added</th><th class="wide-only col-source">Source</th><th class="col-action"><span class="visually-hidden">Actions</span></th></tr></thead><tbody>
        ${m.rows.map(
          (row) => html`<tr><td class="col-address" title="${row.email}">${marked(row.email)}</td><td>${SUPPRESSION_WORDS[row.reason] ?? row.reason}</td>
            <td class="wide-only">${row.added}</td><td class="wide-only">${row.source}</td>
            <td><a href="/suppression/remove?email=${encodeURIComponent(row.email)}">Remove</a></td></tr>`,
        )}</tbody></table>`}
    <section aria-labelledby="add-h"><h2 id="add-h">Add an address</h2>
      <form method="post" action="/suppression">${hiddenCsrf(m.shell.csrf)}
        <div class="field"><label for="email">Email address</label><input id="email" name="email" type="email" required></div>
        <div class="field"><label for="reason">Reason</label><select id="reason" name="reason">
          <option value="opt_out">Opt-out</option><option value="complaint">Complaint</option>
          <option value="bounce">Bounce</option><option value="manual" selected>Manual</option></select></div>
        <div class="field"><label for="note">Note (optional)</label><input id="note" name="note" type="text" maxlength="500"></div>
        ${m.error ? html`<p class="error-text small">${m.error}</p>` : ''}
        ${guardedSubmit(m.shell, 'Add to suppression list', 'outline')}
      </form>
    </section>`,
    { notice: m.notice },
  );
