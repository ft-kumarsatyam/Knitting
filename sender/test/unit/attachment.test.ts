import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  checkUpload,
  cleanFilename,
  looksLikePdf,
  MAX_ATTACHMENT_BYTES,
  sha256Hex,
} from '../../src/core/attachment.ts';
import { canonicalContent, contentHash } from '../../src/core/content-hash.ts';
import { buildMime } from '../../src/gmail/mime.ts';
import { pdf } from '../helpers/pdf.ts';

// Resume attachments (OUTREACHOS_MASTER_BLUEPRINT 11.2 and 11.3, JOB_HUNT_SYSTEM section 9, CONTRACT 4).

const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

describe('upload checks: a real PDF, a size limit and a safe filename', () => {
  it('accepts a well-formed PDF and reports its size and SHA-256', () => {
    const bytes = pdf();
    const result = checkUpload({ filename: 'Asha-Rao-Backend-Northwind.pdf', content: bytes });

    expect(result).toEqual({ ok: true, ref: { filename: 'Asha-Rao-Backend-Northwind.pdf', size: bytes.length, sha256: sha(bytes) } });
    expect(sha256Hex(bytes)).toBe(sha(bytes));
  });

  it('keeps only the last path part of a browser-sent name', () => {
    expect(cleanFilename('C:\\Users\\me\\Resume.pdf')).toBe('Resume.pdf');
    expect(cleanFilename('/home/me/Resume (2).PDF')).toBe('Resume (2).PDF');
  });

  it.each([
    ['no name', ''],
    ['not a .pdf name', 'Resume.docx'],
    ['a double extension trick', 'Resume.pdf.exe'],
    ['a quote (header injection)', 'Resume".pdf'],
    ['a CR LF (header injection)', 'Resume\r\nBcc: x@example.test.pdf'],
    ['a semicolon', 'a;b.pdf'],
    ['a leading dot', '.hidden.pdf'],
    ['dot dot', 'a..b.pdf'],
    ['non-ASCII letters', 'Résumé.pdf'],
    ['a hidden character', 'Resume\u202Efdp.pdf'],
    ['a name over 100 characters', `${'a'.repeat(97)}.pdf`],
  ])('refuses a filename with %s', (_label, filename) => {
    expect(cleanFilename(filename)).toBeNull();
    expect(checkUpload({ filename, content: pdf() })).toEqual({ ok: false, problem: 'bad_name' });
  });

  it('refuses an empty upload (no file chosen)', () => {
    expect(checkUpload({ filename: 'Resume.pdf', content: Buffer.alloc(0) })).toEqual({ ok: false, problem: 'missing' });
  });

  it(`refuses a file over ${MAX_ATTACHMENT_BYTES} bytes`, () => {
    const big = Buffer.concat([pdf(), Buffer.alloc(MAX_ATTACHMENT_BYTES)]);

    expect(checkUpload({ filename: 'Resume.pdf', content: big })).toEqual({ ok: false, problem: 'too_large' });
  });

  it.each([
    ['plain text renamed to .pdf', Buffer.from('hello, I am not a PDF')],
    ['an HTML page renamed to .pdf', Buffer.from('<html><script>alert(1)</script></html>')],
    ['a PDF header with no end marker', Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n')],
    ['junk before the header', Buffer.concat([Buffer.from('MZ'), pdf()])],
  ])('refuses %s', (_label, content) => {
    expect(looksLikePdf(content)).toBe(false);
    expect(checkUpload({ filename: 'Resume.pdf', content })).toEqual({ ok: false, problem: 'not_pdf' });
  });

  it.each([
    ['JavaScript', '4 0 obj\n<< /S /JavaScript /JS (app.alert(1)) >>\nendobj\n'],
    ['a launch action', '4 0 obj\n<< /S /Launch /F (calc.exe) >>\nendobj\n'],
    ['an embedded file', '4 0 obj\n<< /EmbeddedFiles 5 0 R >>\nendobj\n'],
    ['a hex-escaped JavaScript name', '4 0 obj\n<< /S /J#61vaScript >>\nendobj\n'],
  ])('refuses a PDF with %s', (_label, extra) => {
    expect(checkUpload({ filename: 'Resume.pdf', content: pdf(extra) })).toEqual({ ok: false, problem: 'active_content' });
  });

  it('does not refuse a PDF whose compressed stream data happens to contain those bytes', () => {
    expect(checkUpload({ filename: 'Resume.pdf', content: pdf('', 'x/JS y/Launch z') })).toMatchObject({ ok: true });
  });

  it('refuses a password-protected PDF (an applicant tracking system cannot read it)', () => {
    const encrypted = Buffer.from(pdf().toString('latin1').replace('<< /Root 1 0 R >>', '<< /Root 1 0 R /Encrypt 9 0 R >>'), 'latin1');

    expect(checkUpload({ filename: 'Resume.pdf', content: encrypted })).toEqual({ ok: false, problem: 'encrypted' });
  });
});

describe('content hash with an attachment (CONTRACT section 4)', () => {
  const base = { from: 'owner@example.test', to: 'p@example.test', subject: 'S', body: 'B', contactMethodId: 'cm', draftVersion: 1 };
  const file = { filename: 'Resume.pdf', size: 1234, sha256: 'a'.repeat(64) };

  it('is unchanged for a message without an attachment, so existing approvals stay valid', () => {
    const before = JSON.stringify({ body: 'B', contactMethodId: 'cm', draftVersion: 1, from: 'owner@example.test', subject: 'S', to: 'p@example.test' });

    expect(canonicalContent(base)).toBe(before);
    expect(canonicalContent({ ...base, attachment: null })).toBe(before);
    expect(contentHash({ ...base, attachment: null })).toBe(contentHash(base));
  });

  it('covers the file: name, size, SHA-256 and type, as the first sorted key', () => {
    expect(canonicalContent({ ...base, attachment: file })).toBe(
      JSON.stringify({
        attachment: { contentType: 'application/pdf', filename: 'Resume.pdf', sha256: 'a'.repeat(64), size: 1234 },
        body: 'B',
        contactMethodId: 'cm',
        draftVersion: 1,
        from: 'owner@example.test',
        subject: 'S',
        to: 'p@example.test',
      }),
    );
    expect(contentHash({ ...base, attachment: file })).not.toBe(contentHash(base));
  });

  it.each([
    ['filename', { filename: 'Other.pdf' }],
    ['size', { size: 1235 }],
    ['SHA-256', { sha256: 'b'.repeat(64) }],
  ])('changes when the file %s changes', (_label, change) => {
    expect(contentHash({ ...base, attachment: { ...file, ...change } })).not.toBe(contentHash({ ...base, attachment: file }));
  });
});

describe('MIME with a PDF attachment', () => {
  const message = {
    from: 'owner@example.test',
    to: 'person@example.test',
    subject: 'Backend role',
    body: 'Hi,\nMy resume is attached.\n',
    idempotencyKey: 'k-123456',
  };
  const bytes = pdf('', 'x'.repeat(500));

  /** The parts of a multipart/mixed message, split on its boundary. */
  const parts = (mime: string): { boundary: string; parts: string[] } => {
    const boundary = /Content-Type: multipart\/mixed; boundary="([^"]+)"\r\n/.exec(mime)![1]!;
    const body = mime.slice(mime.indexOf('\r\n\r\n') + 4);
    const sections = body.split(`--${boundary}`);

    return { boundary, parts: sections.slice(1, -1) };
  };

  it('without an attachment it stays one plain text part', () => {
    const mime = buildMime(message);

    expect(mime).toContain('Content-Type: text/plain; charset=UTF-8\r\n');
    expect(mime).not.toContain('multipart');
  });

  it('builds multipart/mixed: the text, then the PDF with its exact filename, base64 in 76-character lines', () => {
    const mime = buildMime({ ...message, attachment: { filename: 'Asha-Rao-Resume.pdf', contentType: 'application/pdf', content: bytes } });
    const { boundary, parts: [text, file] } = parts(mime);

    expect(mime).toContain('MIME-Version: 1.0\r\n');
    expect(mime).toContain('X-Knitting-Send-Key: k-123456\r\n');
    expect(mime.trimEnd().endsWith(`--${boundary}--`)).toBe(true);
    expect(text).toContain('Content-Type: text/plain; charset=UTF-8\r\n');
    expect(Buffer.from(text!.split('\r\n\r\n')[1]!.replace(/\r\n/g, ''), 'base64').toString('utf8')).toBe('Hi,\r\nMy resume is attached.\r\n');
    expect(file).toContain('Content-Type: application/pdf; name="Asha-Rao-Resume.pdf"\r\n');
    expect(file).toContain('Content-Disposition: attachment; filename="Asha-Rao-Resume.pdf"\r\n');
    expect(file).toContain('Content-Transfer-Encoding: base64\r\n');

    const encoded = file!.split('\r\n\r\n')[1]!.trim();
    expect(encoded.split('\r\n').every((line) => line.length <= 76)).toBe(true);
    expect(Buffer.from(encoded.replace(/\r\n/g, ''), 'base64').equals(bytes)).toBe(true);
    // The boundary can never occur inside base64 text.
    expect(encoded).not.toContain(boundary);
  });

  it('uses the same boundary for the same send, so the message is reproducible', () => {
    const attachment = { filename: 'R.pdf', contentType: 'application/pdf' as const, content: bytes };

    expect(buildMime({ ...message, attachment })).toBe(buildMime({ ...message, attachment }));
  });

  it.each([
    ['a quote in the filename', { filename: 'a".pdf' }],
    ['a newline in the filename', { filename: 'a\r\nBcc: v@example.test.pdf' }],
    ['a name that is not .pdf', { filename: 'a.exe' }],
    ['another content type', { contentType: 'text/html' }],
    ['bytes that are not a PDF', { content: Buffer.from('<html></html>') }],
    ['no bytes', { content: Buffer.alloc(0) }],
  ])('refuses an attachment with %s', (_label, change) => {
    expect(() =>
      buildMime({ ...message, attachment: { filename: 'R.pdf', contentType: 'application/pdf', content: bytes, ...change } as never }),
    ).toThrow();
  });
});
