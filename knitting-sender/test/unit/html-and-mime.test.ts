import { describe, expect, it } from 'vitest';

import { buildMime } from '../../src/gmail/mime.ts';
import { escapeHtml, html, raw, verbatim } from '../../src/web/html.ts';

describe('HTML escaping', () => {
  it('escapes every interpolated value', () => {
    const evil = `<script>alert("x")</script>&'`;

    expect(escapeHtml(evil)).toBe('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;&#39;');
    expect(html`<p>${evil}</p>`.toString()).toBe(`<p>${escapeHtml(evil)}</p>`);
  });

  it('only passes through fragments explicitly built with html or raw', () => {
    const inner = html`<b>${'<i>'}</b>`;

    expect(html`<p>${inner}${raw('<br>')}</p>`.toString()).toBe('<p><b>&lt;i&gt;</b><br></p>');
    expect(html`<ul>${['<a>', html`<li>ok</li>`]}</ul>`.toString()).toBe('<ul>&lt;a&gt;<li>ok</li></ul>');
  });
});

describe('hidden characters in every interpolated value (T12)', () => {
  it('shows them as visible markers in text and in attributes, so no page can forget', () => {
    const name = 'Asha\u{202E}moc.liame\u{3164}';
    const out = html`<td title="${name}">${name}</td><title>${name}</title>`.toString();

    expect(out).toBe('<td title="Asha⟨U+202E⟩moc.liame⟨U+3164⟩">Asha⟨U+202E⟩moc.liame⟨U+3164⟩</td><title>Asha⟨U+202E⟩moc.liame⟨U+3164⟩</title>');
  });

  it('keeps a form value exact when wrapped in verbatim, still escaped', () => {
    expect(html`<input value="${verbatim('a\u{200B}"b')}">`.toString()).toBe('<input value="a\u{200B}&quot;b">');
  });
});

describe('MIME message for gmail.send', () => {
  const message = {
    from: 'owner@example.test',
    to: 'person@example.test',
    subject: 'Hello – quick note',
    body: 'Hi,\nLine two\n',
    idempotencyKey: 'k-123',
  };

  it('builds one-recipient plain text with an encoded subject and CRLF lines', () => {
    const mime = buildMime(message);

    expect(mime).toContain('To: person@example.test\r\n');
    expect(mime).toContain('From: owner@example.test\r\n');
    expect(mime).toContain('Subject: =?UTF-8?B?');
    expect(mime).toContain('Content-Type: text/plain; charset=UTF-8\r\n');
    expect(mime).toContain('X-Knitting-Send-Key: k-123\r\n');
    expect(mime).not.toMatch(/\r?\nCc:|\r?\nBcc:/i);
    expect(mime.endsWith('\r\n')).toBe(true);
  });

  it.each([
    ['newline in subject', { subject: 'Hi\r\nBcc: victim@example.test' }],
    ['newline in to', { to: 'a@example.test\r\nBcc: b@example.test' }],
    ['two recipients', { to: 'a@example.test, b@example.test' }],
    ['not an address', { to: 'nobody' }],
  ])('rejects %s', (_label, change) => {
    expect(() => buildMime({ ...message, ...change })).toThrow();
  });
});
