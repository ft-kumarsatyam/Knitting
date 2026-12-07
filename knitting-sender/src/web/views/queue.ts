import type { MessageStatus } from '../../core/states.ts';
import { STATUS_WORDS, verificationWord } from '../format.ts';
import { html } from '../html.ts';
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
            <table>
              <thead><tr><th>Status</th><th>Recipient</th><th>Subject</th><th class="wide-only">Verification</th><th class="wide-only">Updated</th></tr></thead>
              <tbody>
              ${section.rows.slice(0, 50).map((row) => {
                const status = STATUS_WORDS[row.status];
                const verification = verificationWord(row.verification);

                return html`<tr>
                  <td>${statusTag(status.word, status.glyph, status.color)}</td>
                  <td><a href="${row.href}">${row.recipient}</a> <span class="tertiary">${row.recipient === row.address ? '' : row.address}</span></td>
                  <td title="${row.subject}">${row.subject || html`<span class="tertiary">No subject</span>`}</td>
                  <td class="wide-only">${verification.glyph} ${verification.word}</td>
                  <td class="wide-only">${row.updated}</td>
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
