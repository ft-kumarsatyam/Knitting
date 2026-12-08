import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { countHidden, verificationWord } from '../../src/web/format.ts';
import { sendConfirmPage } from '../../src/web/views/confirm.ts';
import type { Shell } from '../../src/web/views/layout.ts';
import { queuePage } from '../../src/web/views/queue.ts';

const CSS = readFileSync(new URL('../../src/web/static/knitting-sender.css', import.meta.url), 'utf8');

const shell: Shell = {
  title: 'Approvals',
  current: 'approvals',
  crumbs: [{ label: 'Approvals' }],
  csrf: 'token',
  needsOwnerCount: 3,
  crmUrl: 'http://localhost:2020',
  strip: { sendingEnabled: true, monthRemaining: 397, todayRemaining: 17, testMode: true, unknownCount: 1 },
};

const queue = queuePage({
  shell,
  banners: [],
  crmDraftsUrl: 'http://localhost:2020',
  sections: [
    {
      id: 'waiting',
      title: 'Waiting for review',
      rows: [
        {
          href: '/messages/1',
          status: 'pending_approval',
          recipient: 'Asha Rao',
          address: 'asha@northwind.example',
          subject: 'Backend role at Northwind Labs',
          verification: 'INVALID',
          updated: '8 Dec 2026',
        },
      ],
    },
  ],
});

const confirm = sendConfirmPage({
  shell,
  id: '1',
  to: 'asha@northwind.example',
  verification: 'VALID',
  from: 'you@your-domain.example',
  subject: 'Hello\u{200B}',
  body: 'zero\u{200B}width and bidi\u{202E}override',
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
});

// WCAG relative luminance for #rrggbb (sRGB) and color(display-p3 r g b).
const linear = (channel: number) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
const luminance = (value: string): number => {
  const hex = value.match(/^#([0-9a-f]{6})$/i);

  if (hex) {
    const [r, g, b] = [0, 2, 4].map((offset) => linear(parseInt(hex[1]!.slice(offset, offset + 2), 16) / 255));

    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  }

  const p3 = value.match(/^color\(display-p3 ([\d.]+) ([\d.]+) ([\d.]+)\)$/);

  if (!p3) throw new Error(`Unsupported colour ${value}`);
  const [r, g, b] = p3.slice(1).map((part) => linear(Number(part)));

  return 0.2289746 * r! + 0.6917385 * g! + 0.0792869 * b!;
};
const contrast = (a: string, b: string) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);

  return (high! + 0.05) / (low! + 0.05);
};

const variables = (block: string): Record<string, string> =>
  Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((match) => [match[1]!, match[2]!.trim()]));
const light = variables(CSS.slice(CSS.indexOf(':root {'), CSS.indexOf('@media (prefers-color-scheme: dark)')));
const dark = { ...light, ...variables(CSS.slice(CSS.indexOf('@media (prefers-color-scheme: dark)'), CSS.indexOf('* { box-sizing'))) };

describe('sender pages work at 390px (T3)', () => {
  it('give every sidebar item a short label for the narrow top bar', () => {
    expect(queue).toContain('<span class="narrow-label">Controls</span>');
    expect(queue).toContain('<span class="narrow-label">Suppression</span>');
    expect(CSS).toMatch(/\.sidebar a, \.sidebar button\.link \{ white-space: nowrap;/);
  });

  it('let the header grow instead of overlapping the page', () => {
    expect(CSS).toContain('.header { min-height: 48px;');
    expect(CSS).not.toMatch(/\.header \{ height: 48px/);
  });

  it('lay the queue out as two-line rows on narrow screens and truncate on wide ones', () => {
    expect(queue).toContain('<table class="queue">');
    expect(queue).toContain('class="col-subject"');
    expect(CSS).toContain('table-layout: fixed');
    expect(CSS).toMatch(/\.queue tr \{ display: flex; flex-wrap: wrap;/);
  });
});

describe('text contrast is at least 4.5:1 (T4)', () => {
  const pairs: [label: string, text: string, background: string][] = [
    ['green tag', '--success-text', '--success-bg'],
    ['red tag', '--danger-text', '--danger-bg'],
    ['orange and yellow tags', '--warning-text', '--warning-bg'],
    ['warning text on the page', '--warning-text', '--t-background-primary'],
    ['error text on the page', '--danger-text', '--t-background-primary'],
    ['Approved tag', '--accent-text', '--t-accent-quaternary'],
    ['links', '--accent-text', '--t-background-primary'],
    ['links on a callout', '--accent-text', '--t-background-secondary'],
    ['tertiary text', '--t-font-color-tertiary', '--t-background-primary'],
    ['tertiary text on a callout', '--t-font-color-tertiary', '--t-background-secondary'],
  ];

  for (const [mode, palette] of [['light', light], ['dark', dark]] as const) {
    for (const [label, text, background] of pairs) {
      it(`${label}, ${mode}`, () => {
        expect(contrast(palette[text]!, palette[background]!)).toBeGreaterThanOrEqual(4.5);
      });
    }

    it(`white on the accent button, ${mode}`, () => {
      expect(contrast('#ffffff', palette['--accent-fill']!)).toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe('status is never shown by colour alone', () => {
  it('colours verification tags as in DESIGN_SPEC 3.4 and keeps the word', () => {
    expect(verificationWord('VALID').color).toBe('green');
    expect(verificationWord('UNVERIFIED').color).toBe('gray');
    expect(verificationWord('INVALID').color).toBe('red');
    expect(verificationWord('SOMETHING_NEW')).toEqual({ word: 'SOMETHING_NEW', glyph: '?', color: 'gray' });
    expect(queue).toContain('Invalid');
  });
});

describe('the queue marks hidden characters in contact and draft text (T12)', () => {
  const hostile = queuePage({
    shell,
    banners: [],
    crmDraftsUrl: 'http://localhost:2020',
    sections: [
      {
        id: 'waiting',
        title: 'Waiting for review',
        rows: [
          {
            href: '/messages/2',
            status: 'pending_approval',
            recipient: 'Ravi\u{061C} Kumar',
            address: 'ravi\u{200B}@example.test',
            subject: 'Invoice \u{202E}fdp.exe',
            verification: 'VALID',
            updated: '8 Dec 2026',
          },
        ],
      },
    ],
  });

  it('shows a styled marker in the subject cell instead of letting U+202E reverse it', () => {
    expect(hostile).toContain('Invoice <span class="marker">⟨U+202E⟩</span>fdp.exe');
    expect(hostile).toContain('Ravi<span class="marker">⟨U+061C⟩</span> Kumar');
    expect(hostile).toContain('ravi<span class="marker">⟨ZWSP⟩</span>@example.test');
  });

  it('leaves no raw hidden character anywhere on the page, tooltips included', () => {
    expect(countHidden(hostile)).toBe(0);
    expect(hostile).toContain('title="Invoice ⟨U+202E⟩fdp.exe"');
  });
});

describe('send confirmation shows the body as the review page does (DESIGN_SPEC 1.6)', () => {
  it('marks hidden characters instead of letting them act on the text', () => {
    expect(confirm).toContain('<span class="marker">⟨ZWSP⟩</span>');
    expect(confirm).toContain('<span class="marker">⟨U+202E⟩</span>');
    expect(confirm).not.toContain('\u{202E}');
    expect(confirm).not.toContain('\u{200B}');
  });
});

describe('sender pages stay script-free', () => {
  it('render no script and no inline style', () => {
    for (const page of [queue, confirm]) {
      expect(page).not.toMatch(/<script/i);
      expect(page).not.toMatch(/\sstyle="/);
    }
  });
});
