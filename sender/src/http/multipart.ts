// A strict multipart/form-data reader for the one form that uploads a file (the attachment form).
// Top-level pages run no scripts, so the upload is a plain HTML form; this avoids a new dependency.
// It accepts what browsers send for such a form and refuses anything else.

export class MultipartError extends Error {
  readonly statusCode = 400;
}

export type UploadedFile = { field: string; filename: string; contentType: string; content: Buffer };
export type MultipartForm = { fields: Record<string, string>; file: UploadedFile | null };

const BOUNDARY = /^[0-9A-Za-z'()+_,./:=?-]{1,70}$/;
const NAME = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_HEADER_BYTES = 2048;
const MAX_FIELD_BYTES = 4096;

const boundaryOf = (contentType: string): string => {
  const match = /;\s*boundary=(?:"([^"]+)"|([^\s;]+))/i.exec(contentType);
  const boundary = match?.[1] ?? match?.[2] ?? '';

  if (!/^multipart\/form-data\s*;/i.test(contentType) || !BOUNDARY.test(boundary)) throw new MultipartError('No valid multipart boundary.');

  return boundary;
};

/** name and filename from `Content-Disposition: form-data; name="..."; filename="..."`. */
const disposition = (headers: string): { name: string; filename: string | null } => {
  const line = headers.split('\r\n').find((header) => /^content-disposition:/i.test(header));

  if (!line) throw new MultipartError('A part has no Content-Disposition.');

  const value = line.slice(line.indexOf(':') + 1).trim();

  if (!/^form-data\s*(;|$)/i.test(value)) throw new MultipartError('A part is not form-data.');

  const name = /;\s*name="([^"]*)"/i.exec(value)?.[1];
  const filename = /;\s*filename="([^"]*)"/i.exec(value)?.[1] ?? null;

  if (!name || !NAME.test(name)) throw new MultipartError('A part has no usable name.');

  return { name, filename };
};

const contentTypeOf = (headers: string): string => {
  const line = headers.split('\r\n').find((header) => /^content-type:/i.test(header));

  return line ? line.slice(line.indexOf(':') + 1).trim().toLowerCase() : 'text/plain';
};

/**
 * Parses the whole body (already limited in size by the route). At most one file part; text fields at
 * most 4 KB each, each name once; at most `maxFields` parts in all.
 */
export const parseMultipart = (body: Buffer, contentType: string, limits: { maxFileBytes: number; maxFields: number }): MultipartForm => {
  const boundary = boundaryOf(contentType);
  const delimiter = Buffer.from(`--${boundary}`);
  const separator = Buffer.from(`\r\n--${boundary}`);
  // No prototype: a part named __proto__ is just a field.
  const fields: Record<string, string> = Object.create(null);
  let file: UploadedFile | null = null;
  let parts = 0;

  if (!body.subarray(0, delimiter.length).equals(delimiter)) throw new MultipartError('The body does not start with the boundary.');

  let at = delimiter.length;

  for (;;) {
    const after = body.subarray(at, at + 2).toString('latin1');

    if (after === '--') break; // closing delimiter
    if (after !== '\r\n') throw new MultipartError('Malformed boundary line.');

    parts += 1;

    if (parts > limits.maxFields) throw new MultipartError('Too many parts.');

    const headerStart = at + 2;
    const headerEnd = body.indexOf('\r\n\r\n', headerStart, 'latin1');

    if (headerEnd < 0 || headerEnd - headerStart > MAX_HEADER_BYTES) throw new MultipartError('Malformed part headers.');

    const headers = body.subarray(headerStart, headerEnd).toString('utf8');
    const contentStart = headerEnd + 4;
    const contentEnd = body.indexOf(separator, contentStart);

    if (contentEnd < 0) throw new MultipartError('No closing boundary.');

    const { name, filename } = disposition(headers);
    const content = body.subarray(contentStart, contentEnd);

    if (filename !== null) {
      if (file) throw new MultipartError('Only one file can be sent.');
      if (content.length > limits.maxFileBytes) throw new MultipartError('The file is too large.');

      file = { field: name, filename, contentType: contentTypeOf(headers), content: Buffer.from(content) };
    } else {
      if (Object.hasOwn(fields, name)) throw new MultipartError('A field was sent twice.');
      if (content.length > MAX_FIELD_BYTES) throw new MultipartError('A field is too long.');

      fields[name] = content.toString('utf8');
    }

    at = contentEnd + separator.length;
  }

  return { fields, file };
};
