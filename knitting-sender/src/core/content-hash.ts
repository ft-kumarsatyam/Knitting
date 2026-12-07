import { createHash } from 'node:crypto';

/** The fields an approval covers (CONTRACT section 4). */
export type MessageContent = {
  from: string;
  to: string;
  subject: string;
  body: string;
  contactMethodId: string;
  draftVersion: number;
};

export const normalizeAddress = (address: string): string => address.trim().toLowerCase();

export const normalizeLineEndings = (text: string): string => text.replace(/\r\n?/g, '\n');

/** Canonical JSON: keys sorted, `to` trimmed and lowercased, line endings `\n`. */
export const canonicalContent = (content: MessageContent): string =>
  JSON.stringify({
    body: normalizeLineEndings(content.body),
    contactMethodId: content.contactMethodId,
    draftVersion: content.draftVersion,
    from: content.from,
    subject: normalizeLineEndings(content.subject),
    to: normalizeAddress(content.to),
  });

export const contentHash = (content: MessageContent): string =>
  createHash('sha256').update(canonicalContent(content), 'utf8').digest('hex');
