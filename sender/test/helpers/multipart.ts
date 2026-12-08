export const BOUNDARY = '----KnittingTestBoundary7MA4YWxk';

export type Part = { name: string; value: string | Buffer; filename?: string; type?: string };

/** A multipart/form-data body as a browser builds it for a form with enctype="multipart/form-data". */
export const multipartBody = (parts: Part[], boundary = BOUNDARY): Buffer =>
  Buffer.concat([
    ...parts.flatMap((part) => [
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"${part.filename !== undefined ? `; filename="${part.filename}"` : ''}\r\n` +
          (part.type ? `Content-Type: ${part.type}\r\n` : '') +
          '\r\n',
      ),
      Buffer.isBuffer(part.value) ? part.value : Buffer.from(part.value, 'utf8'),
      Buffer.from('\r\n'),
    ]),
    Buffer.from(`--${boundary}--\r\n`),
  ]);

/** Text fields plus one PDF named `filename` in the `file` field. */
export const uploadBody = (fields: Record<string, string>, file: { filename: string; content: Buffer; type?: string }): Buffer =>
  multipartBody([
    ...Object.entries(fields).map(([name, value]) => ({ name, value })),
    { name: 'file', value: file.content, filename: file.filename, type: file.type ?? 'application/pdf' },
  ]);
