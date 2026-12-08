import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';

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

describe('crash between commit and Gmail', () => {
  it('a crash after the reservation commits leaves the message sending; start-up makes it unknown with the reservation kept', async () => {
    const { message } = await h.approved();
    h.hooks.afterReserve = async () => {
      throw new Error('simulated crash');
    };

    await expect(h.service.send(message.id, key(), OWNER)).rejects.toThrow('simulated crash');
    expect(h.gmail.calls).toBe(0);
    expect(await h.status(message.id)).toBe('sending');

    const restarted = h.makeService();
    expect(await restarted.recoverInterruptedSends()).toBe(1);

    expect(await h.status(message.id)).toBe('unknown');
    expect((await h.reservations(message.id))[0]!.state).toBe('unknown');
    expect(await h.quota('2026-03')).toEqual({ accepted: 0, reserved: 1 });
    expect(await h.auditActions(message.id)).toContain('send.recovered_unknown');

    // No blind resend.
    delete h.hooks.afterReserve;
    expect(await restarted.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'not_approved' });
    expect(h.gmail.calls).toBe(0);
  });

  it('recovery running during an in-flight send: the Gmail id is still kept (G2 M3)', async () => {
    const { message } = await h.approved();
    h.hooks.afterReserve = async () => {
      expect(await h.makeService().recoverInterruptedSends()).toBe(1);
    };

    const outcome = await h.service.send(message.id, key(), OWNER);

    expect(h.gmail.calls).toBe(1);
    expect(outcome).toMatchObject({ result: 'unknown', code: 'late_result' });
    const record = await h.service.getMessage(message.id);
    expect(record).toMatchObject({
      status: 'unknown',
      resultCode: 'late_result',
      gmailMessageId: h.gmail.sent[0]!.messageId,
      gmailThreadId: expect.any(String),
    });
    expect(record.resultDetail).toContain(h.gmail.sent[0]!.messageId);
    expect(await h.auditActions(message.id)).toEqual(expect.arrayContaining(['send.recovered_unknown', 'send.late_result']));
    expect(await h.quota('2026-03')).toEqual({ accepted: 0, reserved: 1 });

    // Still the owner's decision; the id is there to check against Gmail Sent.
    await h.service.resolveUnknown(message.id, 'sent', OWNER);
    expect(await h.quota('2026-03')).toEqual({ accepted: 1, reserved: 0 });
    expect(await h.service.getMessage(message.id)).toMatchObject({ status: 'sent', gmailMessageId: h.gmail.sent[0]!.messageId });
  });

  it('recovery during an in-flight send that Gmail refuses: stays unknown and records the refusal', async () => {
    const { message } = await h.approved();
    h.gmail.mode = 'refuse';
    h.hooks.afterReserve = async () => {
      await h.makeService().recoverInterruptedSends();
    };

    expect(await h.service.send(message.id, key(), OWNER)).toMatchObject({ result: 'unknown', code: 'late_result' });
    expect(await h.service.getMessage(message.id)).toMatchObject({ status: 'unknown', gmailMessageId: null });
    expect(await h.auditActions(message.id)).toContain('send.late_result');
  });

  it('a real process killed (SIGKILL) after commit and before Gmail: recovery marks it unknown', async () => {
    const { message } = await h.approved();
    const { app } = inject('db');
    const child = spawn(process.execPath, [resolve(import.meta.dirname, '../helpers/crash-child.ts')], {
      env: { ...process.env, CRASH_DB: JSON.stringify(app), CRASH_MESSAGE_ID: message.id, CRASH_CRM_DRAFT: JSON.stringify(h.crm.drafts.get(message.crmMessageId)) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr += chunk));
    const signal = await new Promise<NodeJS.Signals | null>((done) => child.on('exit', (_code, sig) => done(sig)));

    expect(stderr).toBe('');
    expect(signal).toBe('SIGKILL');
    expect(await h.status(message.id)).toBe('sending');

    expect(await h.makeService().recoverInterruptedSends()).toBe(1);
    expect(await h.status(message.id)).toBe('unknown');
    expect(await h.quota('2026-03')).toEqual({ accepted: 0, reserved: 1 });
  });
});

describe('Asia/Kolkata month and day boundaries', () => {
  it('a send at 23:59 IST on the last day counts in that month; one minute later counts in the next', async () => {
    await h.setQuota('2026-03', 400, 0);
    const { message: late } = await h.approved();
    const { message: next } = await h.approved();

    h.clock.now = new Date('2026-03-31T18:29:00Z'); // 23:59 IST, 31 March
    expect(await h.service.send(late.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'monthly_cap' });

    h.clock.now = new Date('2026-03-31T18:30:00Z'); // 00:00 IST, 1 April
    expect(await h.service.send(next.id, key(), OWNER)).toMatchObject({ result: 'sent' });
    expect(await h.quota('2026-04')).toEqual({ accepted: 1, reserved: 0 });
    expect((await h.reservations(next.id))[0]).toMatchObject({ month_key: '2026-04', day_key: '2026-04-01' });
  });

  it('a reservation counts in the month it was made, even when resolved after the boundary', async () => {
    h.gmail.mode = 'timeout';
    const { message } = await h.approved();
    h.clock.now = new Date('2026-03-31T18:29:00Z');
    await h.service.send(message.id, key(), OWNER);
    expect(await h.quota('2026-03')).toEqual({ accepted: 0, reserved: 1 });

    h.clock.now = new Date('2026-04-01T05:00:00Z');
    await h.service.resolveUnknown(message.id, 'sent', OWNER);

    expect(await h.quota('2026-03')).toEqual({ accepted: 1, reserved: 0 });
    expect(await h.quota('2026-04')).toEqual({ accepted: 0, reserved: 0 });
  });

  it('daily pacing resets at midnight IST, not midnight UTC', async () => {
    await h.service.setDailyLimit(1, OWNER);
    const messages = await Promise.all([h.approved(), h.approved(), h.approved()]);

    h.clock.now = new Date('2026-03-10T10:00:00Z'); // 15:30 IST, 10 March
    expect(await h.service.send(messages[0].message.id, key(), OWNER)).toMatchObject({ result: 'sent' });

    h.clock.now = new Date('2026-03-10T18:29:59Z'); // 23:59:59 IST, same day (and before UTC midnight)
    expect(await h.service.send(messages[1].message.id, key(), OWNER)).toEqual({
      result: 'blocked',
      reason: 'daily_limit',
    });

    h.clock.now = new Date('2026-03-10T18:30:00Z'); // 00:00 IST, 11 March (still 10 March in UTC)
    expect(await h.service.send(messages[1].message.id, key(), OWNER)).toMatchObject({ result: 'sent' });
  });

  it('an unknown send keeps counting toward the daily limit', async () => {
    await h.service.setDailyLimit(1, OWNER);
    h.gmail.mode = 'timeout';
    const first = await h.approved();
    const second = await h.approved();
    await h.service.send(first.message.id, key(), OWNER);
    h.gmail.mode = 'accept';

    expect(await h.service.send(second.message.id, key(), OWNER)).toEqual({
      result: 'blocked',
      reason: 'daily_limit',
    });
  });

  it('the quota summary reports the current IST month', async () => {
    h.clock.now = new Date('2026-04-30T18:30:00Z');
    await h.setQuota('2026-05', 12, 2);

    expect(await h.service.quotaSummary()).toMatchObject({
      monthKey: '2026-05',
      accepted: 12,
      reserved: 2,
      remaining: 386,
      cap: 400,
      dayKey: '2026-05-01',
    });
  });
});
