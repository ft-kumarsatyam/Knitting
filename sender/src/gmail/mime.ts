import { normalizeLineEndings } from '../core/content-hash.ts';

export type OutgoingEmail = {
  from: string;
  to: string;
  subject: string;
  body: string;
  /** Also written as a header so the owner can find the message when reconciling. */
  idempotencyKey: string;
};

// One plain address, no display name, no list. Deliberately strict.
const SINGLE_ADDRESS = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export const isSingleAddress = (value: string): boolean => value.length <= 254 && SINGLE_ADDRESS.test(value);

const assertHeaderSafe = (name: string, value: string): void => {
  if (/[\r\n\0]/.test(value)) throw new Error(`${name} must be a single line.`);
};

const encodeWord = (text: string): string =>
  /^[\x20-\x7e]*$/.test(text) ? text : `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;

const wrapBase64 = (text: string): string =>
  (Buffer.from(text, 'utf8').toString('base64').match(/.{1,76}/g) ?? []).join('\r\n');

/** RFC 5322 message, plain text, exactly one recipient. */
export const buildMime = (email: OutgoingEmail): string => {
  for (const [name, value] of Object.entries({ From: email.from, To: email.to, Subject: email.subject })) {
    assertHeaderSafe(name, value);
  }

  if (!isSingleAddress(email.to)) throw new Error('To must be exactly one email address.');
  if (!isSingleAddress(email.from)) throw new Error('From must be one email address.');
  if (!/^[A-Za-z0-9-]{1,100}$/.test(email.idempotencyKey)) throw new Error('Unexpected idempotency key format.');

  const body = normalizeLineEndings(email.body).replace(/\n/g, '\r\n');

  return [
    `From: ${email.from}`,
    `To: ${email.to}`,
    `Subject: ${encodeWord(email.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    `X-Knitting-Send-Key: ${email.idempotencyKey}`,
    '',
    wrapBase64(body),
    '',
  ].join('\r\n');
};
