import { createHash } from 'node:crypto';

import type { AttachmentRef } from './attachment.ts';

/** The fields an approval covers (CONTRACT section 4). */
export type MessageContent = {
  from: string;
  to: string;
  subject: string;
  body: string;
  contactMethodId: string;
  draftVersion: number;
  /** The attached PDF, if any. Absent or null: the hash is exactly what it was before attachments existed. */
  attachment?: AttachmentRef | null;
};

export const normalizeAddress = (address: string): string => address.trim().toLowerCase();

export const normalizeLineEndings = (text: string): string => text.replace(/\r\n?/g, '\n');

/**
 * Canonical JSON: keys sorted, `to` trimmed and lowercased, line endings `\n`. With an attachment the
 * object also has `attachment: {contentType, filename, sha256, size}` (its key sorts first); without one
 * that key is left out, so a message with no file keeps the hash an existing approval was given for.
 */
export const canonicalContent = (content: MessageContent): string => {
  const fields = {
    body: normalizeLineEndings(content.body),
    contactMethodId: content.contactMethodId,
    draftVersion: content.draftVersion,
    from: content.from,
    subject: normalizeLineEndings(content.subject),
    to: normalizeAddress(content.to),
  };
  const file = content.attachment;

  return JSON.stringify(
    file
      ? { attachment: { contentType: 'application/pdf', filename: file.filename, sha256: file.sha256, size: file.size }, ...fields }
      : fields,
  );
};

export const contentHash = (content: MessageContent): string =>
  createHash('sha256').update(canonicalContent(content), 'utf8').digest('hex');
