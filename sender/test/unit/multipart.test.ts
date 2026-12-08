import { describe, expect, it } from 'vitest';

import { MultipartError, parseMultipart } from '../../src/http/multipart.ts';
import { BOUNDARY, multipartBody } from '../helpers/multipart.ts';
import { pdf } from '../helpers/pdf.ts';

// The attachment form is a plain HTML form (top-level pages run no scripts), so it posts
// multipart/form-data. The sender parses it itself (no new dependency), strictly.

const TYPE = `multipart/form-data; boundary=${BOUNDARY}`;
const LIMITS = { maxFileBytes: 4096, maxFields: 8 };

describe('multipart/form-data parser', () => {
  it('reads text fields and one file, byte for byte', () => {
    const bytes = pdf('', '\r\n--not-the-boundary\r\n');
    const parsed = parseMultipart(
      multipartBody([
        { name: 'csrf', value: 'token-1' },
        { name: 'contentHash', value: 'h' },
        { name: 'file', value: bytes, filename: 'Resume.pdf', type: 'application/pdf' },
      ]),
      TYPE,
      LIMITS,
    );

    expect(parsed.fields).toEqual({ csrf: 'token-1', contentHash: 'h' });
    expect(parsed.file).toMatchObject({ field: 'file', filename: 'Resume.pdf', contentType: 'application/pdf' });
    expect(parsed.file!.content.equals(bytes)).toBe(true);
  });

  it('accepts a quoted boundary and decodes text as UTF-8', () => {
    const parsed = parseMultipart(multipartBody([{ name: 'note', value: 'café' }]), `multipart/form-data; boundary="${BOUNDARY}"`, LIMITS);

    expect(parsed.fields.note).toBe('café');
    expect(parsed.file).toBeNull();
  });

  it('reports an empty file input (no file chosen) as a file with no bytes', () => {
    const parsed = parseMultipart(multipartBody([{ name: 'file', value: '', filename: '', type: 'application/octet-stream' }]), TYPE, LIMITS);

    expect(parsed.file).toMatchObject({ filename: '', content: Buffer.alloc(0) });
  });

  it.each([
    ['no boundary', 'multipart/form-data', multipartBody([{ name: 'a', value: 'b' }])],
    ['a body that does not start with the boundary', TYPE, Buffer.from('garbage')],
    ['no closing boundary', TYPE, Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="a"\r\n\r\nb`)],
    ['a part without a name', TYPE, Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data\r\n\r\nb\r\n--${BOUNDARY}--\r\n`)],
    ['a part that is not form-data', TYPE, Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: attachment; name="a"\r\n\r\nb\r\n--${BOUNDARY}--\r\n`)],
    ['the same field twice', TYPE, multipartBody([{ name: 'csrf', value: 'a' }, { name: 'csrf', value: 'b' }])],
    [
      'two files',
      TYPE,
      multipartBody([
        { name: 'file', value: pdf(), filename: 'a.pdf' },
        { name: 'other', value: pdf(), filename: 'b.pdf' },
      ]),
    ],
    ['too many fields', TYPE, multipartBody(Array.from({ length: 9 }, (_, i) => ({ name: `f${i}`, value: 'x' })))],
    ['a file over the limit', TYPE, multipartBody([{ name: 'file', value: Buffer.alloc(4097, 1), filename: 'a.pdf' }])],
    ['a text field over 4 KB', TYPE, multipartBody([{ name: 'note', value: 'x'.repeat(4097) }])],
  ])('refuses %s', (_label, type, body) => {
    expect(() => parseMultipart(body, type, LIMITS)).toThrow(MultipartError);
  });
});
