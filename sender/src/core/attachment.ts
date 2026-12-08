// Resume attachments (OUTREACHOS_MASTER_BLUEPRINT 11.2 and 11.3, JOB_HUNT_SYSTEM section 9, CONTRACT 4).
// One PDF per message, attached by the owner on the sender's own review page and stored in the sender's
// database. Its name, size and SHA-256 are part of the content hash, so the approval covers the file.
import { createHash } from 'node:crypto';

import { SenderError } from './errors.ts';

/**
 * 2 MiB. A resume is normally well under 1 MB. The Gmail adapter sends the whole message as base64url in
 * one JSON request, so the file grows by about 1.8 times on the wire; staying small keeps that request
 * far below any limit and avoids the spam filtering large attachments from a new domain attract.
 */
export const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;
export const PDF_CONTENT_TYPE = 'application/pdf';

/** What the content hash and the approval cover. */
export type AttachmentRef = { filename: string; size: number; sha256: string };

/**
 * Letters, digits, space, dot, underscore, parentheses and hyphen, starting with a letter or digit,
 * ending in .pdf, at most 100 characters, no "..". Nothing that could end a quoted header value or start
 * a new header line (no quotes, semicolons, backslashes, CR or LF), and nothing that needs encoding.
 * The database (migration 006) checks the same pattern.
 */
export const SAFE_PDF_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,95}\.[Pp][Dd][Ff]$/;

export const isSafePdfName = (name: string): boolean => SAFE_PDF_NAME.test(name) && !name.includes('..');

export type AttachmentProblem = 'missing' | 'too_large' | 'bad_name' | 'not_pdf' | 'active_content' | 'encrypted';

export const ATTACHMENT_PROBLEMS: AttachmentProblem[] = ['missing', 'too_large', 'bad_name', 'not_pdf', 'active_content', 'encrypted'];

export const attachmentProblemText = (problem: AttachmentProblem): string => {
  switch (problem) {
    case 'missing':
      return 'Choose a PDF file first.';
    case 'too_large':
      return `The file is larger than ${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB. Export a smaller PDF.`;
    case 'bad_name':
      return 'Rename the file using only letters, digits, spaces, dots, dashes, underscores and brackets, ending in .pdf (for example Firstname-Lastname-Role-Company.pdf).';
    case 'not_pdf':
      return 'The file is not a PDF. Export the resume as a PDF and attach that.';
    case 'active_content':
      return 'The PDF contains JavaScript, a launch action or an embedded file. Export a plain PDF without them.';
    case 'encrypted':
      return 'The PDF is password-protected. Applicant tracking systems often cannot read those; export it without a password.';
  }
};

/** An upload the sender refuses. `problem` says why; the message is safe to show. */
export class AttachmentRefused extends SenderError {
  readonly problem: AttachmentProblem;

  constructor(problem: AttachmentProblem) {
    super('invalid_attachment', `${attachmentProblemText(problem)} Nothing was attached.`);
    this.problem = problem;
  }
}

export const sha256Hex = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

/** The last path part of a browser-sent name, trimmed, or null when it is not a safe PDF name. */
export const cleanFilename = (raw: string): string | null => {
  const base = raw.split(/[/\\]/).pop()!.trim();

  return isSafePdfName(base) ? base : null;
};

/** `%PDF-x.y` at the very start and `%%EOF` near the end. */
export const looksLikePdf = (content: Buffer): boolean => {
  if (content.length < 16) return false;
  if (!/^%PDF-\d\.\d/.test(content.subarray(0, 8).toString('latin1'))) return false;

  return content.subarray(Math.max(0, content.length - 1024)).toString('latin1').includes('%%EOF');
};

/**
 * The PDF's object syntax outside stream data, with #xx escapes in names decoded. Stream data (where
 * compressed bytes live) is dropped, so random bytes there cannot look like a keyword.
 */
const objectSyntax = (content: Buffer): string =>
  content
    .toString('latin1')
    .replace(/stream\r?\n[\s\S]*?endstream/g, 'stream endstream')
    .replace(/#([0-9A-Fa-f]{2})/g, (_match, hex: string) => String.fromCharCode(parseInt(hex, 16)));

/** Best effort: names in uncompressed object syntax. Objects packed inside compressed object streams are not seen. */
const ACTIVE_CONTENT = /\/(?:JavaScript|JS|Launch|EmbeddedFiles?|RichMedia)(?![A-Za-z0-9])/;
const ENCRYPTED = /\/Encrypt(?![A-Za-z0-9])/;

export type UploadCheck = { ok: true; ref: AttachmentRef } | { ok: false; problem: AttachmentProblem };

/** Every check on an upload, in the order the owner can fix them. Pure: stores nothing. */
export const checkUpload = (upload: { filename: string; content: Buffer }): UploadCheck => {
  if (upload.content.length === 0) return { ok: false, problem: 'missing' };
  if (upload.content.length > MAX_ATTACHMENT_BYTES) return { ok: false, problem: 'too_large' };

  const filename = cleanFilename(upload.filename);

  if (!filename) return { ok: false, problem: 'bad_name' };
  if (!looksLikePdf(upload.content)) return { ok: false, problem: 'not_pdf' };

  const syntax = objectSyntax(upload.content);

  if (ENCRYPTED.test(syntax)) return { ok: false, problem: 'encrypted' };
  if (ACTIVE_CONTENT.test(syntax)) return { ok: false, problem: 'active_content' };

  return { ok: true, ref: { filename, size: upload.content.length, sha256: sha256Hex(upload.content) } };
};

/** "213 bytes" or "184 KB (188416 bytes)": the exact count is always shown. */
export const fileSizeText = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} bytes`;

  const human = bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

  return `${human} (${bytes} bytes)`;
};
