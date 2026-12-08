import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { countHidden } from '../../src/web/format.ts';
import { confirmPage, sendConfirmPage, type SendConfirmModel } from '../../src/web/views/confirm.ts';
import type { Shell } from '../../src/web/views/layout.ts';
import { reviewPage, type ReviewModel } from '../../src/web/views/review.ts';

// Review findings M1 and M3 (docs/SINGLE_SCREEN_DESIGN.md):
// - M1: what is approved or sent (recipient and subject) sits right beside Approve and Send now, the
//   recipient is in the button label, and inside the frame the button depends on both being visible.
// - M3: Approve, Send now and Turn on carry the time the page was shown, so the server can ignore a
//   press that comes too soon after the page opened (a double click hijacked by a page the CRM opened).

const CSS = readFileSync(new URL('../../src/web/static/knitting-sender.css', import.meta.url), 'utf8');
const TO = 'asha@northwind.example';
const SUBJECT = 'Backend role at Northwind Labs';

const shell = (embedded = false): Shell => ({
  title: 'Review',
  current: 'approvals',
  crumbs: [{ label: 'Approvals' }],
  csrf: 'token',
  shown: '1765000000000.abc123',
  needsOwnerCount: 0,
  crmUrl: 'http://localhost:2020',
  strip: { sendingEnabled: true, monthRemaining: 397, todayRemaining: 17, testMode: true, unknownCount: 0 },
  embedded,
  path: '/messages/1',
});

const review = (overrides: Partial<ReviewModel> = {}): string =>
  reviewPage({
    shell: shell(),
    notice: null,
    banners: [],
    id: '1',
    title: 'Asha Rao',
    subtitle: ['Northwind Labs'],
    status: 'pending_approval',
    from: 'you@your-domain.example',
    to: TO,
    verification: 'VALID',
    verificationNote: 'Checked today.',
    subject: SUBJECT,
    body: 'Hi Asha,\n\nI saw the Backend Engineer opening.',
    links: [],
    words: 9,
    editUrl: 'http://localhost:2020/x',
    contentHash: 'hash-1',
    step1: { text: 'Read the email, then approve this exact version.', approve: true, approveDisabledReason: null },
    step2: { kind: 'approve_first' },
    checks: [],
    checkedAt: '14:32',
    limits: { monthLabel: 'December 2026', used: 3, left: 397, waiting: 0, todayUsed: 3, pace: 20, todayLeft: 17, nextMonth: '1 January' },
    more: { reject: true, cancel: false, reply: false, bounce: false },
    unknown: null,
    approvedVersion: null,
    factsUsed: null,
    evidence: null,
    history: [],
    technical: [],
    attachment: null,
    attachmentForm: null,
    ...overrides,
  });

const confirm = (overrides: Partial<SendConfirmModel> = {}): string =>
  sendConfirmPage({
    shell: shell(),
    id: '1',
    to: TO,
    verification: 'VALID',
    from: 'you@your-domain.example',
    subject: SUBJECT,
    body: 'Hi Asha,',
    monthLabel: 'December 2026',
    usedAfter: 4,
    leftAfter: 396,
    todayAfter: 4,
    pace: 20,
    warnings: [],
    blocker: null,
    approvalId: 'approval',
    contentHash: 'hash',
    idempotencyKey: 'key',
    attachment: null,
    ...overrides,
  });

const formOf = (page: string, action: string): string => {
  const start = page.indexOf(`<form method="post" action="${action}"`);

  if (start < 0) throw new Error(`No form for ${action}`);

  return page.slice(start, page.indexOf('</form>', start));
};

const buttonOf = (form: string): string => /<button[^>]*type="submit"[^>]*>[\s\S]*?<\/button>/.exec(form)?.[0] ?? '';

describe('Approve shows what is approved right beside the button (M1)', () => {
  it('puts the recipient in the button label', () => {
    expect(buttonOf(formOf(review(), '/messages/1/approve'))).toMatch(/>Approve this version for asha@northwind\.example<\/button>$/);
  });

  it('shows the recipient and subject inside the approve form, with ids the frame check can watch', () => {
    const form = formOf(review(), '/messages/1/approve');

    expect(form).toMatch(/id="approve-to"[^>]*>asha@northwind\.example</);
    expect(form).toMatch(new RegExp(`id="approve-subject"[^>]*>${SUBJECT}<`));
    expect(form.indexOf('id="approve-to"')).toBeLessThan(form.indexOf('<button'));
  });

  it('inside the frame, Approve depends on the recipient, subject and attachment being visible too', () => {
    const button = buttonOf(formOf(review({ shell: shell(true) }), '/messages/1/approve'));

    expect(button).toContain('data-guard');
    expect(button).toContain('data-guard-needs="approve-to approve-subject approve-attachment"');
    expect(button).toContain('disabled');
  });

  it('escapes the recipient and subject and marks hidden characters there too', () => {
    const page = review({ to: 'a\u{202E}b@example.com', subject: '<b>Hi</b>\u{200B}' });
    const form = formOf(page, '/messages/1/approve');

    expect(buttonOf(form)).toContain('a<span class="marker">⟨U+202E⟩</span>b@example.com');
    expect(form).toContain('&lt;b&gt;Hi&lt;/b&gt;<span class="marker">⟨ZWSP⟩</span>');
    expect(countHidden(page)).toBe(0);
  });

  it('shows "No subject" in the summary for an empty subject', () => {
    expect(formOf(review({ subject: '' }), '/messages/1/approve')).toMatch(/id="approve-subject"[^>]*><span class="tertiary">No subject<\/span>/);
  });
});

describe('Send now shows what is sent right beside the button (M1)', () => {
  it('puts the recipient in the button label and the recipient and subject in the form', () => {
    const form = formOf(confirm(), '/messages/1/send');

    expect(buttonOf(form)).toMatch(/>Send now to asha@northwind\.example<\/button>$/);
    expect(form).toMatch(/id="send-to"[^>]*>asha@northwind\.example</);
    expect(form).toMatch(new RegExp(`id="send-subject"[^>]*>${SUBJECT}<`));
  });

  it('inside the frame, Send now depends on the recipient, subject and attachment being visible too', () => {
    const button = buttonOf(formOf(confirm({ shell: shell(true) }), '/messages/1/send'));

    expect(button).toContain('data-guard-needs="send-to send-subject send-attachment"');
  });
});

describe('a confirmation page button depends on its question being visible inside the frame (M1)', () => {
  const turnOn = (embedded: boolean) =>
    confirmPage({
      shell: shell(embedded),
      title: 'Turn sending on?',
      text: 'Approved emails can then be sent when you press Send.',
      action: '/controls/sending',
      hidden: { enabled: 'true' },
      submitLabel: 'Turn on',
      submitTone: 'accent',
      backHref: '/controls',
      backLabel: 'Back',
      arm: true,
    });

  it('gives the question an id and makes the framed button depend on it', () => {
    expect(turnOn(true)).toMatch(/<h1 id="confirm-title">Turn sending on\?<\/h1>/);
    expect(buttonOf(formOf(turnOn(true), '/controls/sending'))).toContain('data-guard-needs="confirm-title"');
  });

  it('carries the shown time and the arming delay when asked (Turn on, M3)', () => {
    const form = formOf(turnOn(false), '/controls/sending');

    expect(form).toContain('name="shown" value="1765000000000.abc123"');
    expect(buttonOf(form)).toMatch(/class="button accent[^"]*\barm\b/);
  });
});

describe('Approve, Send now and Turn on carry the time the page was shown (M3)', () => {
  it('in the approve and send forms, at the top level and in the frame', () => {
    for (const embedded of [false, true]) {
      const approve = formOf(review({ shell: shell(embedded) }), '/messages/1/approve');
      const send = formOf(confirm({ shell: shell(embedded) }), '/messages/1/send');

      for (const form of [approve, send]) {
        expect(form).toContain('name="shown" value="1765000000000.abc123"');
        expect(buttonOf(form)).toMatch(/class="button accent[^"]*\barm\b/);
      }
    }
  });

  it('not on buttons that only reject, cancel or stop', () => {
    expect(formOf(review(), '/messages/1/reject')).not.toContain('name="shown"');
  });

  it('the stylesheet ignores clicks on an arming button for a moment after the page opens, without fading it', () => {
    const rule = /\.button\.arm \{[^}]*\}/.exec(CSS)?.[0] ?? '';
    const frames = /@keyframes arm \{[\s\S]*?\n\}/.exec(CSS)?.[0] ?? '';

    expect(rule).toMatch(/animation: arm 1\.6s steps\(1, end\)/);
    expect(frames).toMatch(/pointer-events: none/);
    // Any opacity below 1 counts as covered for the frame's visibility check.
    expect(frames).not.toMatch(/opacity|filter|transform/);
  });

  it('long recipients and subjects wrap inside the button and summary instead of overflowing at 420px', () => {
    expect(CSS).toMatch(/\.button\.wrap \{[^}]*height: auto[^}]*overflow-wrap: anywhere/);
    expect(CSS).toMatch(/\.approve-what \{[^}]*overflow-wrap: anywhere/);
  });
});

describe('the attachment is shown before approval and beside Approve and Send now', () => {
  const file = { filename: 'Asha-Rao-Backend.pdf', sizeText: '184 KB (188416 bytes)', sha256: 'ab'.repeat(32), href: '/messages/1/attachment' };

  it('the email card shows the exact filename, size, full SHA-256 and a link to open the PDF', () => {
    const page = review({ attachment: file });

    expect(page).toContain('Asha-Rao-Backend.pdf');
    expect(page).toContain('184 KB (188416 bytes)');
    expect(page).toContain('ab'.repeat(32));
    expect(page).toMatch(/<a href="\/messages\/1\/attachment" target="_blank" rel="noopener">Open the PDF/);
  });

  it('inside the frame the PDF opens in the frame itself, where the frame session counts', () => {
    expect(review({ attachment: file, shell: shell(true) })).toMatch(/<a href="\/messages\/1\/attachment">Open the PDF/);
  });

  it('the approve and send summaries name the file, or say None', () => {
    expect(formOf(review({ attachment: file }), '/messages/1/approve')).toMatch(/id="approve-attachment"[^>]*>Asha-Rao-Backend\.pdf · 184 KB/);
    expect(formOf(review(), '/messages/1/approve')).toMatch(/id="approve-attachment"[^>]*>None</);
    expect(formOf(confirm({ attachment: file }), '/messages/1/send')).toMatch(/id="send-attachment"[^>]*>Asha-Rao-Backend\.pdf · 184 KB/);
    expect(formOf(confirm(), '/messages/1/send')).toMatch(/id="send-attachment"[^>]*>None</);
  });

  it('the send confirmation lists the file with its SHA-256', () => {
    const page = confirm({ attachment: file });

    expect(page).toContain('ab'.repeat(32));
  });

  it('offers attach, replace and remove only while the file may change, and warns when that withdraws an approval', () => {
    const add = review({ attachmentForm: { withdraws: false } });
    expect(formOf(add, '/messages/1/attachment')).toContain('enctype="multipart/form-data"');
    expect(formOf(add, '/messages/1/attachment')).toMatch(/<button[^>]*>Attach PDF<\/button>/);
    expect(add).not.toContain('/messages/1/attachment/remove');

    const replace = review({ attachment: file, attachmentForm: { withdraws: true } });
    expect(formOf(replace, '/messages/1/attachment')).toMatch(/<button[^>]*>Replace PDF<\/button>/);
    expect(formOf(replace, '/messages/1/attachment/remove')).toMatch(/<button[^>]*>Remove PDF<\/button>/);
    expect(replace).toMatch(/withdraws your approval/);

    expect(review({ attachment: file, attachmentForm: null })).not.toContain('action="/messages/1/attachment');
  });

  it('inside the frame the attach and remove buttons are guarded like every other change', () => {
    const page = review({ attachment: file, attachmentForm: { withdraws: false }, shell: shell(true) });

    expect(buttonOf(formOf(page, '/messages/1/attachment'))).toContain('data-guard');
    expect(buttonOf(formOf(page, '/messages/1/attachment/remove'))).toContain('data-guard');
  });
});
