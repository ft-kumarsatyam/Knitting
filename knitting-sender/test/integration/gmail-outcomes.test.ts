import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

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

const MONTH = '2026-03';

describe('Gmail results', () => {
  it('a definite refusal becomes failed and releases the reservation', async () => {
    h.gmail.mode = 'refuse';
    const { message } = await h.approved();

    expect(await h.service.send(message.id, key(), OWNER)).toMatchObject({ result: 'failed' });
    expect(await h.status(message.id)).toBe('failed');
    expect(await h.quota(MONTH)).toEqual({ accepted: 0, reserved: 0 });
    expect((await h.reservations(message.id))[0]!.state).toBe('released');
  });

  it.each([
    ['timeout', 'timeout'],
    ['5xx', 'server-error'],
    ['dropped connection', 'throw'],
    ['unreadable reply', 'garbled'],
  ] as const)('%s becomes unknown, keeps its reservation and counts against the cap', async (_label, mode) => {
    h.gmail.mode = mode;
    const { message } = await h.approved();

    expect(await h.service.send(message.id, key(), OWNER)).toMatchObject({ result: 'unknown' });
    expect(await h.status(message.id)).toBe('unknown');
    expect(await h.quota(MONTH)).toEqual({ accepted: 0, reserved: 1 });
    expect((await h.reservations(message.id))[0]!.state).toBe('unknown');
    expect(h.gmail.calls).toBe(1);
  });

  it.each([
    ['refuse', 'failed', 'gmail_refused'],
    ['timeout', 'unknown', 'timeout'],
    ['server-error', 'unknown', 'server_error'],
    ['throw', 'unknown', 'connection_dropped'],
    ['garbled', 'unknown', 'unreadable_reply'],
  ] as const)('records a reason code the page can name (%s -> %s, %s)', async (mode, status, code) => {
    h.gmail.mode = mode;
    const { message } = await h.approved();
    const outcome = await h.service.send(message.id, key(), OWNER);

    expect(outcome).toMatchObject({ result: status, code });
    expect(await h.service.getMessage(message.id)).toMatchObject({ status, resultCode: code });
    if (mode === 'timeout') expect((await h.service.getMessage(message.id)).resultDetail).toMatch(/0\.3 seconds/);
  });

  it('an unknown send is never retried: a new send attempt is blocked and Gmail is not called', async () => {
    h.gmail.mode = 'timeout';
    const { message } = await h.approved();
    await h.service.send(message.id, key(), OWNER);
    h.gmail.mode = 'accept';

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'not_approved' });
    expect(h.gmail.calls).toBe(1);
  });

  it('only the owner resolves unknown: as sent it counts as accepted', async () => {
    h.gmail.mode = 'timeout';
    const { message } = await h.approved();
    await h.service.send(message.id, key(), OWNER);

    const resolved = await h.service.resolveUnknown(message.id, 'sent', OWNER, {
      note: 'https://mail.google.com/mail/u/0/#sent/abc',
    });

    expect(resolved.status).toBe('sent');
    expect(await h.quota(MONTH)).toEqual({ accepted: 1, reserved: 0 });
    expect((await h.reservations(message.id))[0]!.state).toBe('accepted');
    expect(await h.auditActions(message.id)).toContain('send.resolved_sent');
  });

  it('only the owner resolves unknown: as failed it releases the reservation', async () => {
    h.gmail.mode = 'server-error';
    const { message } = await h.approved();
    await h.service.send(message.id, key(), OWNER);

    const resolved = await h.service.resolveUnknown(message.id, 'failed', OWNER);

    expect(resolved.status).toBe('failed');
    expect(await h.quota(MONTH)).toEqual({ accepted: 0, reserved: 0 });
  });

  it('an unknown message with a stored Gmail message id cannot be marked as not sent (Gmail accepted it)', async () => {
    const { message } = await h.approved();
    // Start-up recovery runs while Gmail is answering: the late answer stores Gmail's id on the unknown message.
    h.hooks.afterReserve = async () => {
      await h.makeService().recoverInterruptedSends();
    };
    await h.service.send(message.id, key(), OWNER);
    const gmailId = h.gmail.sent[0]!.messageId;
    expect(await h.service.getMessage(message.id)).toMatchObject({ status: 'unknown', gmailMessageId: gmailId });

    await expect(h.service.resolveUnknown(message.id, 'failed', OWNER)).rejects.toMatchObject({
      code: 'invalid_state',
      message: expect.stringContaining(gmailId),
    });
    expect(await h.status(message.id)).toBe('unknown');
    expect((await h.reservations(message.id))[0]!.state).toBe('unknown');
    expect(await h.quota(MONTH)).toEqual({ accepted: 0, reserved: 1 });
    expect(await h.auditActions(message.id)).not.toContain('send.resolved_failed');

    // Marking it as sent is still the owner's decision.
    await expect(h.service.resolveUnknown(message.id, 'sent', OWNER)).resolves.toMatchObject({ status: 'sent', gmailMessageId: gmailId });
  });

  it('resolving is refused for messages that are not unknown', async () => {
    const { message } = await h.approved();

    await expect(h.service.resolveUnknown(message.id, 'sent', OWNER)).rejects.toMatchObject({ code: 'invalid_state' });
  });

  it('records bounced and replied by hand; a bounce suppresses the address', async () => {
    const bounced = await h.approved({ to: 'gone@example.test' });
    const replied = await h.approved();
    await h.service.send(bounced.message.id, key(), OWNER);
    await h.service.send(replied.message.id, key(), OWNER);

    await h.service.recordOutcome(bounced.message.id, 'bounced', OWNER, { suppress: true });
    await h.service.recordOutcome(replied.message.id, 'replied', OWNER);

    expect(await h.status(bounced.message.id)).toBe('bounced');
    expect(await h.status(replied.message.id)).toBe('replied');
    expect(await h.service.isSuppressed('gone@example.test')).toBe(true);
  });

  it('a bounce can be recorded without suppressing the address', async () => {
    const { message } = await h.approved({ to: 'keep@example.test' });
    await h.service.send(message.id, key(), OWNER);
    await h.service.recordOutcome(message.id, 'bounced', OWNER, { suppress: false });

    expect(await h.service.isSuppressed('keep@example.test')).toBe(false);
  });

  it('keeps a per-message history from the audit log, oldest first', async () => {
    h.gmail.mode = 'timeout';
    const { message } = await h.approved();
    await h.service.send(message.id, key(), OWNER);
    await h.service.resolveUnknown(message.id, 'failed', OWNER);

    const history = await h.service.history(message.id);
    expect(history.map((event) => [event.actor, event.action])).toEqual([
      ['owner', 'message.opened'],
      ['owner', 'message.approved'],
      ['owner', 'send.reserved'],
      ['system', 'send.unknown'],
      ['owner', 'send.resolved_failed'],
    ]);
    expect(history[3]!.details).toMatchObject({ code: 'timeout' });
  });

  it('a Gmail adapter that is not ready blocks before any reservation', async () => {
    const { message } = await h.approved();
    h.gmail.readiness = async () => ({ ready: false, reason: 'Gmail is not connected.' });

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'gmail_not_ready' });
    expect(await h.reservations()).toEqual([]);
    delete (h.gmail as { readiness?: unknown }).readiness;
  });
});
