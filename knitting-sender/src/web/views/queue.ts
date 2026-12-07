import type { MessageStatus } from '../../core/states.ts';
import { STATUS_WORDS, verificationWord } from '../format.ts';
import { html, marked } from '../html.ts';
import { page, statusTag, type Banner, type Shell } from './layout.ts';

export type QueueRow = {
  href: string;
  status: MessageStatus;
  recipient: string;
  address: string;
  subject: string;
  verification: string;
  updated: string;
};

export type QueueSection = { id: string; title: string; rows: QueueRow[] };

export type QueueModel = { shell: Shell; banners: Banner[]; sections: QueueSection[]; crmDraftsUrl: string };

export const queuePage = (m: QueueModel): string => {
  const sections = m.sections.filter((section) => section.rows.length > 0);

  return page(
    m.shell,
    html`<div><h1 class="page">Approvals</h1>
      <p class="tertiary">Every email waits here. Nothing is sent until you press Send.</p></div>
    ${sections.length === 0
      ? html`<div class="empty"><p aria-hidden="true">☑</p><p><strong>Nothing to review</strong></p>
          <p>Drafts you write in Knitting appear here.</p>
          <a href="${m.crmDraftsUrl}" target="_blank" rel="noopener noreferrer">Open drafts in Knitting ↗</a></div>`
      : sections.map(
          (section) => html`<section id="${section.id}" aria-labelledby="${section.id}-h">
            <h2 id="${section.id}-h">${section.title} <span class="tertiary">· ${section.rows.length}</span></h2>
            <table class="queue">
              <thead><tr><th class="col-status">Status</th><th class="col-recipient">Recipient</th><th class="col-subject">Subject</th><th class="wide-only col-verification">Verification</th><th class="wide-only col-updated">Updated</th></tr></thead>
              <tbody>
              ${section.rows.slice(0, 50).map((row) => {
                const status = STATUS_WORDS[row.status];
                const verification = verificationWord(row.verification);

                return html`<tr>
                  <td class="col-status">${statusTag(status.word, status.glyph, status.color)}</td>
                  <td class="col-recipient" title="${row.recipient === row.address ? row.address : `${row.recipient} · ${row.address}`}"><a href="${row.href}">${marked(row.recipient)}</a> <span class="tertiary">${row.recipient === row.address ? '' : marked(row.address)}</span></td>
                  <td class="col-subject" title="${row.subject}">${row.subject ? marked(row.subject) : html`<span class="tertiary">No subject</span>`}</td>
                  <td class="wide-only col-verification"><span aria-hidden="true">${verification.glyph}</span> ${verification.word}</td>
                  <td class="wide-only col-updated">${row.updated}</td>
                </tr>`;
              })}
              </tbody>
            </table>
            ${section.rows.length > 50 ? html`<p class="tertiary small">${section.rows.length - 50} more not shown.</p>` : ''}
          </section>`,
        )}`,
    { banners: m.banners },
  );
};
