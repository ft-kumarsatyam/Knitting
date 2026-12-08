import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createHarness, key, OWNER, type Harness } from '../helpers/harness.ts';

let h: Harness;

beforeAll(async () => {
  h = await createHarness({ poolSize: 40 });
});

afterAll(() => h.close());

beforeEach(async () => {
  await h.reset();
  await h.enableSending();
  await h.service.setDailyLimit(20, OWNER);
});

const MONTH = '2026-03';
const PARALLEL = 25;

describe('critical concurrency (master plan section 14, CONTRACT section 9)', () => {
  it(`one slot left: ${PARALLEL} parallel sends of different messages, exactly one reserves`, async () => {
    await h.setQuota(MONTH, 399, 0);
    h.gmail.delayMs = 50; // keep the Gmail call in flight while the others try
    const messages = await Promise.all(Array.from({ length: PARALLEL }, () => h.approved()));

    const outcomes = await Promise.all(messages.map(({ message }) => h.service.send(message.id, key(), OWNER)));

    expect(outcomes.filter((outcome) => outcome.result === 'sent')).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome.result === 'blocked' && outcome.reason === 'monthly_cap')).toHaveLength(
      PARALLEL - 1,
    );
    expect(h.gmail.calls).toBe(1);
    expect(await h.quota(MONTH)).toEqual({ accepted: 400, reserved: 0 });
    expect((await h.reservations()).map((row) => row.state)).toEqual(['accepted']);
  });

  it(`one slot left, separate service instances (separate connections): still exactly one`, async () => {
    await h.setQuota(MONTH, 399, 0);
    const messages = await Promise.all(Array.from({ length: PARALLEL }, () => h.approved()));
    const services = messages.map(() => h.makeService());

    const outcomes = await Promise.all(
      messages.map(({ message }, index) => services[index]!.send(message.id, key(), OWNER)),
    );

    expect(outcomes.filter((outcome) => outcome.result === 'sent')).toHaveLength(1);
    expect(await h.quota(MONTH)).toEqual({ accepted: 400, reserved: 0 });
  });

  it(`the same message sent ${PARALLEL} times in parallel with different keys reaches Gmail once`, async () => {
    h.gmail.delayMs = 50;
    const { message } = await h.approved();

    const outcomes = await Promise.all(
      Array.from({ length: PARALLEL }, () => h.service.send(message.id, key(), OWNER)),
    );

    expect(outcomes.filter((outcome) => outcome.result === 'sent')).toHaveLength(1);
    expect(h.gmail.calls).toBe(1);
    expect(await h.quota(MONTH)).toEqual({ accepted: 1, reserved: 0 });
  });

  it(`the same idempotency key submitted ${PARALLEL} times in parallel reaches Gmail once`, async () => {
    h.gmail.delayMs = 50;
    const { message } = await h.approved();
    const sendKey = key();

    const outcomes = await Promise.all(
      Array.from({ length: PARALLEL }, () => h.service.send(message.id, sendKey, OWNER)),
    );

    expect(outcomes.filter((outcome) => outcome.result === 'sent')).toHaveLength(1);
    expect(outcomes.every((outcome) => ['sent', 'duplicate', 'blocked'].includes(outcome.result))).toBe(true);
    expect(h.gmail.calls).toBe(1);
  });

  it('two slots left and 25 parallel sends: exactly two', async () => {
    await h.setQuota(MONTH, 398, 0);
    const messages = await Promise.all(Array.from({ length: PARALLEL }, () => h.approved()));

    const outcomes = await Promise.all(messages.map(({ message }) => h.service.send(message.id, key(), OWNER)));

    expect(outcomes.filter((outcome) => outcome.result === 'sent')).toHaveLength(2);
    expect(await h.quota(MONTH)).toEqual({ accepted: 400, reserved: 0 });
  });

  it('daily pacing holds under a parallel burst', async () => {
    await h.service.setDailyLimit(3, OWNER);
    const messages = await Promise.all(Array.from({ length: PARALLEL }, () => h.approved()));

    const outcomes = await Promise.all(messages.map(({ message }) => h.service.send(message.id, key(), OWNER)));

    expect(outcomes.filter((outcome) => outcome.result === 'sent')).toHaveLength(3);
    expect(outcomes.filter((outcome) => outcome.result === 'blocked' && outcome.reason === 'daily_limit')).toHaveLength(
      PARALLEL - 3,
    );
  });

  it('kill switch turned off during a burst: nothing reserves after the switch commits', async () => {
    const messages = await Promise.all(Array.from({ length: 10 }, () => h.approved()));
    await h.service.setSendingEnabled(false, OWNER);

    const outcomes = await Promise.all(messages.map(({ message }) => h.service.send(message.id, key(), OWNER)));

    expect(outcomes.every((outcome) => outcome.result === 'blocked' && outcome.reason === 'kill_switch')).toBe(true);
    expect(h.gmail.calls).toBe(0);
  });
});
