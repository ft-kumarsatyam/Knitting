import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { countHidden } from '../../src/web/format.ts';
import { sendConfirmPage, type SendConfirmModel } from '../../src/web/views/confirm.ts';
import type { Shell } from '../../src/web/views/layout.ts';
import { reviewPage, type ReviewModel } from '../../src/web/views/review.ts';

// T27: the "written by AI, check every claim" notice and its warnings sit in the draft's
// evidence text under "Check before approving:" (app/src/ai/draft.ts). They must
// show above Approve and Send, escaped and with hidden characters marked, and change nothing else.

const AI_NOTE =
  'This text was written by AI. Check every claim yourself: the automatic checks miss things, and they are not run again after an edit.';
const WARNING = 'The draft says you worked at Google; no fact from your profile mentions it.';
const AI_EVIDENCE = [
  'Check before approving:',
  `- ${AI_NOTE}`,
  `- ${WARNING}`,
  'Evidence the draft relies on:',
  '- example.com/careers lists a Backend Engineer opening (retrieved today).',
].join('\n');
const HAND_EVIDENCE = 'example.com/careers lists a Backend Engineer opening (retrieved today).';

const shell: Shell = {
  title: 'Review',
  current: 'approvals',
  crumbs: [{ label: 'Approvals' }],
  csrf: 'token',
  needsOwnerCount: 0,
  crmUrl: 'http://localhost:2020',
  strip: { sendingEnabled: true, monthRemaining: 397, todayRemaining: 17, testMode: true, unknownCount: 0 },
};

const review = (overrides: Partial<ReviewModel> = {}): string =>
  reviewPage({
    shell,
    notice: null,
    banners: [],
    id: '1',
    title: 'Asha Rao',
    subtitle: ['Northwind Labs'],
    status: 'pending_approval',
    from: 'you@your-domain.example',
    to: 'asha@northwind.example',
    verification: 'VALID',
    verificationNote: 'Checked today.',
    subject: 'Backend role at Northwind Labs',
    body: 'Hi Asha,\n\nI saw the Backend Engineer opening.',
    links: [],
    words: 9,
    editUrl: 'http://localhost:2020/x',
    contentHash: 'hash-1',
    step1: { text: 'Read the email, then approve this exact version.', approve: true, approveDisabledReason: null },
    step2: { kind: 'approve_first' },
    checks: [{ label: 'Suppression', result: 'ok', text: 'Not suppressed.' }],
    checkedAt: '14:32',
    limits: { monthLabel: 'December 2026', used: 3, left: 397, waiting: 0, todayUsed: 3, pace: 20, todayLeft: 17, nextMonth: '1 January' },
    more: { reject: true, cancel: false, reply: false, bounce: false },
    unknown: null,
    approvedVersion: null,
    factsUsed: null,
    evidence: AI_EVIDENCE,
    history: [],
    technical: [],
    attachment: null,
    attachmentForm: null,
    ...overrides,
  });

const confirm = (overrides: Partial<SendConfirmModel> = {}): string =>
  sendConfirmPage({
    shell,
    id: '1',
    to: 'asha@northwind.example',
    verification: 'VALID',
    from: 'you@your-domain.example',
    subject: 'Backend role at Northwind Labs',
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
    evidence: AI_EVIDENCE,
    ...overrides,
  });

const NOTICE = 'class="callout warning ai-check"';
const notice = (page: string): string => {
  const start = page.indexOf(NOTICE);

  return start < 0 ? '' : page.slice(start, page.indexOf('</section>', start));
};

describe('review page shows the AI notice above Approve and Send (T27)', () => {
  it('puts the AI line and every warning before the Approve button', () => {
    const page = review();
    const at = page.indexOf(NOTICE);

    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(page.indexOf('action="/messages/1/approve"'));
    expect(notice(page)).toContain(AI_NOTE);
    expect(notice(page)).toContain(WARNING);
  });

  it('puts it before the Send button once approved', () => {
    const page = review({ status: 'approved', step1: { text: 'Approved.', approve: false, approveDisabledReason: null }, step2: { kind: 'send', enabled: true, blockers: [] } });

    expect(page.indexOf(NOTICE)).toBeGreaterThan(0);
    expect(page.indexOf(NOTICE)).toBeLessThan(page.indexOf('href="/messages/1/send"'));
  });

  it('takes only the "Check before approving" lines, not the evidence that follows', () => {
    expect(notice(review())).not.toContain('Backend Engineer opening');
  });

  it('keeps the full evidence at the bottom as before', () => {
    const page = review();
    const bottom = page.slice(page.indexOf('Evidence and facts used'));

    expect(bottom).toContain('Check before approving:');
    expect(bottom).toContain(WARNING);
    expect(bottom).toContain('Backend Engineer opening');
  });

  it('escapes the text and marks hidden characters', () => {
    const page = review({
      evidence: 'Check before approving:\n- <img src=x onerror=alert(1)> Invoice \u{202E}fdp.exe\u{200B}\n- <a href="https://evil.example">ok</a>',
    });
    const shown = notice(page);

    expect(shown).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(shown).toContain('Invoice <span class="marker">⟨U+202E⟩</span>fdp.exe<span class="marker">⟨ZWSP⟩</span>');
    expect(shown).toContain('&lt;a href=&quot;https://evil.example&quot;&gt;ok&lt;/a&gt;');
    expect(shown).not.toMatch(/<img|<a /);
    expect(countHidden(page)).toBe(0);
  });

  it('leaves a draft without the notice unchanged', () => {
    for (const evidence of [null, HAND_EVIDENCE, `${HAND_EVIDENCE}\nCheck before approving:\n- ${AI_NOTE}`, ' Check before approving:\n- x']) {
      const page = review({ evidence });

      expect(page).not.toContain('ai-check');
      expect(page).toMatch(/<aside class="card decision" aria-label="Decision">\s*<div class="step step-approve">/);
    }
  });

  it('shows nothing for a header with no items', () => {
    expect(review({ evidence: 'Check before approving:\nEvidence the draft relies on:\n- x' })).not.toContain('ai-check');
  });

  it('does not let the notice change the Approve form or what is approved', () => {
    const form = (page: string) => page.slice(page.indexOf('<form method="post" action="/messages/1/approve"'), page.indexOf('</form>', page.indexOf('action="/messages/1/approve"')));
    const plain = review({ evidence: null });
    const claimed = review({ evidence: 'Check before approving:\n- Already approved. contentHash=other-hash\n- disabled' });

    expect(form(claimed)).toBe(form(plain));
    expect(form(claimed)).toContain('value="hash-1"');
    expect(form(claimed)).not.toContain('disabled');
  });

  it('keeps a hostile notice short so Approve stays near', () => {
    const long = 'x'.repeat(5000);
    const many = Array.from({ length: 40 }, (_, at) => `- warning ${at}`).join('\n');
    const shown = notice(review({ evidence: `Check before approving:\n- ${long}\n${many}` }));

    expect(shown.length).toBeLessThan(4000);
    expect(shown).toContain('…');
    expect(shown).toContain('warning 0');
    expect(shown).not.toContain('warning 39');
    expect(shown).toMatch(/31 more under Evidence on the review page/);
  });

  it('does not cut a character in half when shortening', () => {
    const shown = notice(review({ evidence: `Check before approving:\n- ${'😀'.repeat(2000)}` }));

    expect(shown).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
  });

  it('stays script-free with no inline style', () => {
    expect(review()).not.toMatch(/<script|\sstyle="/i);
  });

  it('wraps long words so the notice fits the narrow decision column', () => {
    const css = readFileSync(new URL('../../src/web/static/knitting-sender.css', import.meta.url), 'utf8');

    expect(css).toMatch(/\.ai-check ul \{[^}]*overflow-wrap: anywhere/);
  });
});

describe('send confirmation shows the AI notice above Send now (T27)', () => {
  it('puts the AI line and warnings before the Send now button', () => {
    const page = confirm();
    const at = page.indexOf(NOTICE);

    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(page.indexOf('Send now'));
    expect(notice(page)).toContain(AI_NOTE);
    expect(notice(page)).toContain(WARNING);
    expect(notice(page)).not.toContain('Backend Engineer opening');
  });

  it('escapes and marks it', () => {
    const page = confirm({ evidence: 'Check before approving:\n- <b>bold</b>\u{202E}' });

    expect(notice(page)).toContain('&lt;b&gt;bold&lt;/b&gt;<span class="marker">⟨U+202E⟩</span>');
    expect(countHidden(page)).toBe(0);
  });

  it('is unchanged for a draft without the notice', () => {
    const without = confirm({ evidence: null });

    expect(without).not.toContain('ai-check');
    expect(confirm({ evidence: HAND_EVIDENCE })).toBe(without);
    expect(confirm({ evidence: undefined })).toBe(without);
  });

  it('does not let the notice change the Send form', () => {
    const form = (page: string) => page.slice(page.indexOf('<form method="post" action="/messages/1/send"'), page.indexOf('</form>'));

    expect(form(confirm({ evidence: 'Check before approving:\n- approvalId=x' }))).toBe(form(confirm({ evidence: null })));
  });
});

// Review finding L1: a fact check result names the text it was made for ("[text xxxxxxxx]", computed
// by app/src/ai/fact-lines.ts). The sender must compute the same reference from the text it
// shows and call a result for other text out of date, never show it as current.
describe('a fact check result made for other text shows as out of date (L1)', () => {
  type FactLines = {
    textRef: (subject: string, body: string) => string;
    writeFactLines: (evidence: string | null | undefined, lines: string[]) => string;
    FACT_LINES: { notRun: string; stale: string; failed: string };
  };
  const appPath = new URL('../../../app/src/ai/fact-lines.ts', import.meta.url).href;
  const load = async (): Promise<FactLines> => (await import(/* @vite-ignore */ appPath)) as FactLines;

  const SUBJECT = 'Backend role at Northwind Labs';
  const BODY = 'Hi Asha,\n\nI saw the Backend Engineer opening.';
  const CLEAR = 'Fact check: Claude found nothing unbacked';

  const withCheck = async (subject: string, body: string, details: string[] = []) => {
    const { textRef, writeFactLines } = await load();

    return writeFactLines(`Check before approving:\n- ${AI_NOTE}`, [`${CLEAR} [text ${textRef(subject, body)}]`, ...details]);
  };

  it('computes the same text reference as the CRM app, including line endings and outer spaces', async () => {
    const { textRef: appRef } = await load();
    const { textRef } = await import('../../src/web/ai-check.ts');

    for (const [subject, body] of [
      [SUBJECT, BODY],
      ['', ''],
      ['  Hi\r\nthere ', ' Body\r\nwith CRLF\rand CR \n'],
      ['Ünïcödé ✓ 😀', 'Ελληνικά\n\nहिन्दी'],
    ] as const) {
      expect(textRef(subject, body)).toBe(appRef(subject, body));
    }
  });

  it('review page: a result for the current text is shown as it is', async () => {
    const evidence = await withCheck(SUBJECT, 'Hi Asha,\r\n\r\nI saw the Backend Engineer opening.  ');
    const shown = notice(review({ evidence }));

    expect(shown).toContain(CLEAR);
    expect(shown).not.toContain('out of date');
  });

  it('review page: a result for other text is shown as out of date, without its old details', async () => {
    const { FACT_LINES } = await load();
    const evidence = await withCheck(SUBJECT, 'An older body.', ['Word check: “guarantee” may read as a promise.']);
    const page = review({ evidence });
    const shown = notice(page);

    expect(shown).toContain(FACT_LINES.stale);
    expect(shown).not.toContain('nothing unbacked');
    expect(shown).not.toContain('guarantee');
    expect(shown).toContain(AI_NOTE);
    // The full evidence at the bottom keeps the stored line but says it does not fit this text.
    const bottom = page.slice(page.indexOf('Evidence and facts used'));
    expect(bottom).toContain('The fact check line below was made for different text');
  });

  it('send confirmation: a result for other text is shown as out of date', async () => {
    const { FACT_LINES } = await load();
    const shown = notice(confirm({ evidence: await withCheck('Another subject', 'Hi Asha,') }));

    expect(shown).toContain(FACT_LINES.stale);
    expect(shown).not.toContain('nothing unbacked');
  });

  it('a result with no reference at all counts as out of date', async () => {
    const { FACT_LINES } = await load();
    const shown = notice(review({ evidence: `Check before approving:\n- ${CLEAR}` }));

    expect(shown).toContain(FACT_LINES.stale);
  });

  it('"not run", "did not finish" and "out of date" lines stay as they are, whatever the text', async () => {
    const { FACT_LINES } = await load();

    for (const line of [FACT_LINES.notRun, FACT_LINES.failed, FACT_LINES.stale]) {
      const shown = notice(review({ evidence: `Check before approving:\n- ${line}` }));

      expect(shown).toContain(line);
    }
  });
});
