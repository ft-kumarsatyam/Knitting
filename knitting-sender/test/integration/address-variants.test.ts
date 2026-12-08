import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { addressKey } from '../../src/core/address-key.ts';
import { createHarness, key, OWNER, type Harness } from '../helpers/harness.ts';

// G2 M1: suppression and the earlier-contact warning must not be bypassed by
// address variants. The key drops a +tag on every domain; for gmail.com and
// googlemail.com it also drops dots and treats both domains as one. Mail still
// goes to the address as written.

let h: Harness;

beforeAll(async () => {
  h = await createHarness();
});

afterAll(() => h.close());

beforeEach(() => h.reset());

const MONTH = '2026-03';

describe('address matching key (sender.address_key)', () => {
  const cases: [string, string][] = [
    ['someone@example.test', 'someone@example.test'],
    ['  Some.One@Example.TEST ', 'some.one@example.test'],
    ['someone+news@example.test', 'someone@example.test'],
    ['some.one+a+b@example.test', 'some.one@example.test'],
    ['first.last@gmail.com', 'firstlast@gmail.com'],
    ['First.Last+jobs@GoogleMail.com', 'firstlast@gmail.com'],
    ['f.i.r.s.t@googlemail.com', 'first@gmail.com'],
    ['first.last@gmail.co', 'first.last@gmail.co'],
    ['first.last@mail.gmail.com', 'first.last@mail.gmail.com'],
  ];

  for (const [address, expected] of cases) {
    it(`${JSON.stringify(address)} -> ${expected}`, async () => {
      const { rows } = await h.db.query('SELECT sender.address_key($1) AS k', [address]);

      expect(rows[0].k).toBe(expected);
      // M3: the CRM opt-out check matches contact methods with the JS copy; it must agree with the database.
      expect(addressKey(address)).toBe(rows[0].k);
    });
  }
});

describe('suppression matches address variants', () => {
  const blockedPairs: [string, string][] = [
    ['a.b+x@googlemail.com', 'ab@gmail.com'],
    ['ab@gmail.com', 'A.B+jobs@googlemail.com'],
    ['x+y@example.test', 'x@example.test'],
    ['x@example.test', 'X+promo@Example.test'],
  ];

  for (const [listed, recipient] of blockedPairs) {
    it(`suppressing ${listed} blocks a send to ${recipient}`, async () => {
      await h.enableSending();
      await h.service.addSuppression(listed, 'opt_out', OWNER);
      const { message } = await h.approved({ to: recipient });

      expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'suppressed' });
      expect(h.gmail.calls).toBe(0);
      expect(await h.quota(MONTH)).toEqual({ accepted: 0, reserved: 0 });
      expect(await h.service.isSuppressed(recipient)).toBe(true);
      expect(await h.service.suppressionFor(recipient)).toMatchObject({ reason: 'opt_out', email: listed.toLowerCase() });
    });
  }

  it('dots still matter outside Gmail', async () => {
    await h.enableSending();
    await h.service.addSuppression('a.b@example.test', 'opt_out', OWNER);
    const { message } = await h.approved({ to: 'ab@example.test' });

    expect(await h.service.send(message.id, key(), OWNER)).toMatchObject({ result: 'sent' });
  });

  it('still sends to the address exactly as written (only lowercased, as before)', async () => {
    await h.enableSending();
    const { message } = await h.approved({ to: 'First.Last+Knit@GoogleMail.com' });

    expect(await h.service.send(message.id, key(), OWNER)).toMatchObject({ result: 'sent' });
    expect(h.gmail.sent[0]?.to).toBe('first.last+knit@googlemail.com');
  });

  it('adding a variant of a listed address keeps one entry, and removing a variant removes it', async () => {
    await h.service.addSuppression('ab@gmail.com', 'opt_out', OWNER);
    await h.service.addSuppression('a.b+again@googlemail.com', 'manual', OWNER);

    expect((await h.service.listSuppression()).map((entry) => entry.email)).toEqual(['ab@gmail.com']);

    await h.service.removeSuppression('A.B@googlemail.com', OWNER, 'asked to be contacted again');
    expect(await h.service.listSuppression()).toEqual([]);
  });

  it('a bounce on a variant of a listed address does not fail', async () => {
    await h.enableSending();
    const { message } = await h.approved({ to: 'a.b@gmail.com' });
    expect(await h.service.send(message.id, key(), OWNER)).toMatchObject({ result: 'sent' });
    await h.service.addSuppression('ab+old@googlemail.com', 'manual', OWNER);

    await expect(h.service.recordOutcome(message.id, 'bounced', OWNER, { suppress: true })).resolves.toMatchObject({ status: 'bounced' });
    expect(await h.service.listSuppression()).toHaveLength(1);
  });
});

describe('the earlier-contact warning matches address variants', () => {
  it('finds an earlier send to a +tag or dotted Gmail variant', async () => {
    await h.enableSending();
    const first = await h.approved({ to: 'first.last+one@gmail.com' });
    expect(await h.service.send(first.message.id, key(), OWNER)).toMatchObject({ result: 'sent' });

    const second = await h.pending({ to: 'FirstLast@googlemail.com' });
    const earlier = await h.service.earlierMessagesTo(second.message.toAddress, second.message.id);

    expect(earlier.map((m) => m.id)).toEqual([first.message.id]);
  });

  it('does not match a different person on another domain', async () => {
    await h.enableSending();
    const first = await h.approved({ to: 'firstlast@example.test' });
    expect(await h.service.send(first.message.id, key(), OWNER)).toMatchObject({ result: 'sent' });

    const second = await h.pending({ to: 'firstlast@gmail.com' });

    expect(await h.service.earlierMessagesTo(second.message.toAddress, second.message.id)).toEqual([]);
  });
});
