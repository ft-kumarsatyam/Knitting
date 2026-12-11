import { createHash } from 'node:crypto';

import { isSafePdfName, looksLikePdf, MAX_ATTACHMENT_BYTES, PDF_CONTENT_TYPE } from '../core/attachment.ts';
import { normalizeLineEndings } from '../core/content-hash.ts';

/** The approved PDF, as read and re-hashed inside the send transaction. */
export type OutgoingAttachment = {
  filename: string;
  contentType: typeof PDF_CONTENT_TYPE;
  content: Buffer;
};

export type OutgoingEmail = {
  from: string;
  to: string;
  subject: string;
  body: string;
  /** Also written as a header so the owner can find the message when reconciling. */
  idempotencyKey: string;
  attachment?: OutgoingAttachment;
  /** Our own Message-ID (without angle brackets), so a later follow-up can name it in In-Reply-To. */
  rfcMessageId?: string;
  /** Message-IDs (without angle brackets) of earlier mail in this conversation, oldest first. */
  inReplyTo?: string[];
  /** Gmail thread of the earlier mail; only used by the Gmail adapter, never written into the message. */
  threadId?: string;
};

// One plain address, no display name, no list. Deliberately strict.
const SINGLE_ADDRESS = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export const isSingleAddress = (value: string): boolean => value.length <= 254 && SINGLE_ADDRESS.test(value);

const MESSAGE_ID = /^[A-Za-z0-9._-]{1,120}@[A-Za-z0-9.-]{1,253}$/;

/** The Message-ID we give a send: the send key at the From domain. The same send always has the same id. */
export const messageIdFor = (idempotencyKey: string, from: string): string => `${idempotencyKey}@${from.slice(from.lastIndexOf('@') + 1)}`;

const assertHeaderSafe = (name: string, value: string): void => {
  if (/[\r\n\0]/.test(value)) throw new Error(`${name} must be a single line.`);
};

const encodeWord = (text: string): string =>
  /^[\x20-\x7e]*$/.test(text) ? text : `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;

const wrapBase64 = (bytes: Buffer): string => (bytes.toString('base64').match(/.{1,76}/g) ?? []).join('\r\n');

/** The attachment is checked again here, whatever the caller did: a safe name, a PDF, within the size limit. */
const assertAttachment = (file: OutgoingAttachment): void => {
  if (!isSafePdfName(file.filename)) throw new Error('The attachment name is not a safe PDF filename.');
  if (file.contentType !== PDF_CONTENT_TYPE) throw new Error('Only a PDF can be attached.');
  if (!Buffer.isBuffer(file.content) || file.content.length === 0 || file.content.length > MAX_ATTACHMENT_BYTES) {
    throw new Error('The attachment is empty or too large.');
  }
  if (!looksLikePdf(file.content)) throw new Error('The attachment is not a PDF.');
};

/**
 * RFC 5322 message, exactly one recipient. Plain text; with an attachment, multipart/mixed with the text
 * first and the PDF second. The boundary starts with "=_", which base64 text can never contain, and is
 * derived from the send key and the file, so the same send always builds the same message.
 */
export const buildMime = (email: OutgoingEmail): string => {
  for (const [name, value] of Object.entries({ From: email.from, To: email.to, Subject: email.subject })) {
    assertHeaderSafe(name, value);
  }

  if (!isSingleAddress(email.to)) throw new Error('To must be exactly one email address.');
  if (!isSingleAddress(email.from)) throw new Error('From must be one email address.');
  if (!/^[A-Za-z0-9-]{1,100}$/.test(email.idempotencyKey)) throw new Error('Unexpected idempotency key format.');

  const threading: string[] = [];

  if (email.rfcMessageId !== undefined) {
    if (!MESSAGE_ID.test(email.rfcMessageId)) throw new Error('Unexpected Message-ID format.');
    threading.push(`Message-ID: <${email.rfcMessageId}>`);
  }
  if (email.inReplyTo && email.inReplyTo.length > 0) {
    const ids = email.inReplyTo.slice(-10);

    if (!ids.every((id) => MESSAGE_ID.test(id))) throw new Error('Unexpected In-Reply-To format.');
    threading.push(`In-Reply-To: <${ids[ids.length - 1]}>`, `References: ${ids.map((id) => `<${id}>`).join(' ')}`);
  }
  // A mail address to write to is enough; there is no web endpoint, so no one-click header.
  threading.push(`List-Unsubscribe: <mailto:${email.from}?subject=Unsubscribe>`);

  const body = wrapBase64(Buffer.from(normalizeLineEndings(email.body).replace(/\n/g, '\r\n'), 'utf8'));
  const headers = [`From: ${email.from}`, `To: ${email.to}`, `Subject: ${encodeWord(email.subject)}`, 'MIME-Version: 1.0', ...threading];
  const file = email.attachment;

  if (!file) {
    return [...headers, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', `X-Knitting-Send-Key: ${email.idempotencyKey}`, '', body, ''].join(
      '\r\n',
    );
  }

  assertAttachment(file);

  const boundary = `=_knitting_${createHash('sha256').update(email.idempotencyKey).update(file.content).digest('hex').slice(0, 32)}`;

  return [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    `X-Knitting-Send-Key: ${email.idempotencyKey}`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    body,
    `--${boundary}`,
    `Content-Type: ${PDF_CONTENT_TYPE}; name="${file.filename}"`,
    `Content-Disposition: attachment; filename="${file.filename}"`,
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(file.content),
    `--${boundary}--`,
    '',
  ].join('\r\n');
};
