import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildMime, messageIdFor } from '../../src/gmail/mime.ts';
import { createHarness, key, OWNER, type Harness } from '../helpers/harness.ts';

let h: Harness;

beforeAll(async () => {
  h = await createHarness();
});

afterAll(() => h.close());

beforeEach(async () => {
  await h.reset();
  await h.enableSending();
});

const TO = 'maya@example.test';

const sendOne = async (subject: string, to = TO) => {
  const { message } = await h.approved({ to, subject });
  const sendKey = key();
  const outcome = await h.service.send(message.id, sendKey, OWNER);

  expect(outcome).toMatchObject({ result: 'sent' });

  return { message, sendKey, last: h.gmail.sent[h.gmail.sent.length - 1]! };
};

describe('threading', () => {
  it('every send carries its own Message-ID and a mailto List-Unsubscribe, and the first one is a new thread', async () => {
    const first = await sendOne('Backend role');
    const mime = buildMime(first.last);

    expect(first.last.inReplyTo).toBeUndefined();
    expect(first.last.threadId).toBeUndefined();
    expect(mime).toContain(`Message-ID: <${messageIdFor(first.sendKey, first.last.from)}>`);
    expect(mime).toContain(`List-Unsubscribe: <mailto:${first.last.from}?subject=Unsubscribe>`);
    expect(mime).not.toContain('List-Unsubscribe-Post');
    expect(mime).not.toContain('In-Reply-To');
  });

  it('a second email to the same person with the same subject replies to the first', async () => {
    const first = await sendOne('Backend role');
    const second = await sendOne('Backend role');
    const sent = await h.service.getMessage(first.message.id);

    expect(second.last.inReplyTo).toEqual([messageIdFor(first.sendKey, first.last.from)]);
    expect(second.last.threadId).toBe(sent.gmailThreadId);

    const mime = buildMime(second.last);

    expect(mime).toContain(`In-Reply-To: <${messageIdFor(first.sendKey, first.last.from)}>`);
    expect(mime).toContain(`References: <${messageIdFor(first.sendKey, first.last.from)}>`);
  });

  it('matches the same person through +tags and Gmail dots, like suppression does', async () => {
    const first = await sendOne('Backend role', 'maya.k@gmail.com');
    const second = await sendOne('Backend role', 'mayak+jobs@gmail.com');

    expect(second.last.inReplyTo).toEqual([messageIdFor(first.sendKey, first.last.from)]);
  });

  it('does not thread on another subject, another person, or an unsent earlier message', async () => {
    await sendOne('Backend role');

    expect((await sendOne('A different subject')).last.inReplyTo).toBeUndefined();
    expect((await sendOne('Backend role', 'someone-else@example.test')).last.inReplyTo).toBeUndefined();

    h.gmail.mode = 'refuse';
    const { message } = await h.approved({ to: 'new@example.test', subject: 'Failed one' });
    await h.service.send(message.id, key(), OWNER);
    h.gmail.mode = 'accept';

    expect((await sendOne('Failed one', 'new@example.test')).last.inReplyTo).toBeUndefined();
  });

  it('a third email names both earlier ones, oldest first, and replies to the latest', async () => {
    const first = await sendOne('Backend role');
    const second = await sendOne('Backend role');
    const third = await sendOne('Backend role');
    const a = messageIdFor(first.sendKey, first.last.from);
    const b = messageIdFor(second.sendKey, second.last.from);

    expect(third.last.inReplyTo).toEqual([a, b]);
    expect(buildMime(third.last)).toContain(`References: <${a}> <${b}>`);
  });

  it('threading never changes what was approved: the content hash is the same and nothing extra is sent', async () => {
    await sendOne('Backend role');
    const { message } = await h.approved({ to: TO, subject: 'Backend role' });
    const hash = message.contentHash;

    await h.service.send(message.id, key(), OWNER);

    expect((await h.service.getMessage(message.id)).contentHash).toBe(hash);
    expect(h.gmail.sent).toHaveLength(2);
  });
});
