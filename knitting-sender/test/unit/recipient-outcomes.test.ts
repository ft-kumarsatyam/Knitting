import { describe, expect, it } from 'vitest';

import { addressKey } from '../../src/core/address-key.ts';
import { pickRecipientOutcome, recipientOutcomeText } from '../../src/core/recipient-outcome.ts';
import { addressSearchPatterns, matchRecipientOutcomes } from '../../src/crm/recipient-outcomes.ts';

// Review finding M3: an opt-out or bounce recorded as a pipeline entry outcome in the CRM
// must stop the sender. A pipeline entry counts when it is the draft's own entry, belongs
// to the recipient person, or belongs to any contact method whose address is the same
// address under the sender's variant rule (sender.address_key).

const RECIPIENT = { address: 'asha.rao@gmail.com', contactMethodId: 'cm-1', personId: 'p-1', pipelineEntryId: 'pe-own' };

describe('addressKey (the JS copy of sender.address_key)', () => {
  // The same cases as test/integration/address-variants.test.ts, which also runs them through the SQL function.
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
    it(`${JSON.stringify(address)} -> ${expected}`, () => {
      expect(addressKey(address)).toBe(expected);
    });
  }
});

describe('matching pipeline entries to the recipient', () => {
  const entry = (id: string, personId: string | null, outcome: string) => ({ id, personId, outcome });

  it('finds the draft’s own pipeline entry', () => {
    expect(
      matchRecipientOutcomes(RECIPIENT, { contactMethods: [], messages: [], entries: [entry('pe-own', null, 'OPT_OUT')] }),
    ).toEqual([{ entryId: 'pe-own', outcome: 'OPT_OUT', match: 'draft' }]);
  });

  it('finds an entry of the recipient person', () => {
    expect(
      matchRecipientOutcomes(RECIPIENT, { contactMethods: [], messages: [], entries: [entry('pe-2', 'p-1', 'BOUNCED')] }),
    ).toEqual([{ entryId: 'pe-2', outcome: 'BOUNCED', match: 'person' }]);
  });

  it('finds an entry of another person whose contact method is a variant of the address', () => {
    const contactMethods = [{ id: 'cm-9', address: ' Asha.Rao+jobs@GoogleMail.com ', personId: 'p-9' }];

    expect(
      matchRecipientOutcomes(RECIPIENT, { contactMethods, messages: [], entries: [entry('pe-9', 'p-9', 'OPT_OUT')] }),
    ).toEqual([{ entryId: 'pe-9', outcome: 'OPT_OUT', match: 'address' }]);
  });

  it('finds an entry linked through an earlier email to a variant of the address', () => {
    const contactMethods = [{ id: 'cm-9', address: 'ashara.o@gmail.com', personId: null }];
    const messages = [{ contactMethodId: 'cm-9', pipelineEntryId: 'pe-9' }];

    expect(matchRecipientOutcomes(RECIPIENT, { contactMethods, messages, entries: [entry('pe-9', null, 'BOUNCED')] })).toEqual([
      { entryId: 'pe-9', outcome: 'BOUNCED', match: 'address' },
    ]);
  });

  it('finds an entry linked through an earlier email to the recipient’s own contact method', () => {
    const messages = [{ contactMethodId: 'cm-1', pipelineEntryId: 'pe-old' }];

    expect(matchRecipientOutcomes(RECIPIENT, { contactMethods: [], messages, entries: [entry('pe-old', 'p-other', 'OPT_OUT')] })).toEqual([
      { entryId: 'pe-old', outcome: 'OPT_OUT', match: 'address' },
    ]);
  });

  it('ignores other addresses, other people and other outcomes', () => {
    const contactMethods = [
      { id: 'cm-a', address: 'asha.rao@gmail.co', personId: 'p-a' },
      { id: 'cm-b', address: 'asharao1@gmail.com', personId: 'p-b' },
      { id: 'cm-c', address: 'asha.rao@example.test', personId: 'p-c' },
    ];
    const messages = [{ contactMethodId: 'cm-c', pipelineEntryId: 'pe-c2' }];
    const entries = [
      entry('pe-a', 'p-a', 'OPT_OUT'),
      entry('pe-b', 'p-b', 'BOUNCED'),
      entry('pe-c', 'p-c', 'OPT_OUT'),
      entry('pe-c2', null, 'OPT_OUT'),
      entry('pe-own', 'p-1', 'REJECTION'),
      entry('pe-x', 'p-1', 'NONE'),
      entry('pe-y', 'p-1', 'NO_RESPONSE'),
    ];

    expect(matchRecipientOutcomes(RECIPIENT, { contactMethods, messages, entries })).toEqual([]);
  });

  it('works without a person or a pipeline entry on the draft', () => {
    const recipient = { address: 'x@example.test', contactMethodId: 'cm-x', personId: null, pipelineEntryId: null };

    expect(matchRecipientOutcomes(recipient, { contactMethods: [], messages: [], entries: [entry('pe', null, 'OPT_OUT')] })).toEqual([]);
  });
});

describe('which outcome is reported', () => {
  it('reports an opt-out before a bounce, and the closest match first', () => {
    expect(
      pickRecipientOutcome([
        { entryId: 'a', outcome: 'BOUNCED', match: 'draft' },
        { entryId: 'b', outcome: 'OPT_OUT', match: 'address' },
        { entryId: 'c', outcome: 'OPT_OUT', match: 'person' },
      ]),
    ).toEqual({ entryId: 'c', outcome: 'OPT_OUT', match: 'person' });
    expect(pickRecipientOutcome([])).toBeNull();
  });

  it('says in plain words what was recorded and where', () => {
    expect(recipientOutcomeText('OPT_OUT', 'draft')).toBe(
      'The pipeline entry of this draft in Knitting records an opt-out. Nothing can be approved or sent to this address. If that is a mistake, change the Outcome of that pipeline entry in Knitting.',
    );
    expect(recipientOutcomeText('BOUNCED', 'person')).toContain('A pipeline entry for this person in Knitting records a bounce.');
    expect(recipientOutcomeText('OPT_OUT', 'address')).toContain(
      'A pipeline entry for this address in Knitting records an opt-out (it may be on another contact with the same address: +tags and Gmail dots are ignored).',
    );
  });
});

describe('search patterns for contact methods with a variant of the address', () => {
  // The CRM filter cannot compute the key, so the sender asks for a superset with ILIKE and
  // keeps only exact key matches. A pattern must never miss a variant.
  const ilike = (pattern: string, value: string): boolean => {
    let regex = '';

    for (const char of pattern) {
      regex += char === '%' ? '.*' : char === '_' ? '.' : char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    return new RegExp(`^${regex}$`, 'is').test(value);
  };
  const found = (recipient: string, stored: string) => addressSearchPatterns(recipient).some((pattern) => ilike(pattern, stored));

  const variants: [string, string][] = [
    ['asha.rao@gmail.com', 'asharao@gmail.com'],
    ['asha.rao@gmail.com', 'A.S.H.A.R.A.O+x@GoogleMail.com'],
    ['asharao@googlemail.com', ' asha.rao+jobs@gmail.com '],
    ['x@example.test', 'X+promo@Example.test'],
    ['x+y@example.test', 'x@example.test'],
    ['x@example.test', ' x@example.test'],
    ['under_score@example.test', 'under_score+a@example.test'],
    ['per%cent@example.test', 'per%cent@example.test'],
  ];

  for (const [recipient, stored] of variants) {
    it(`a search for ${recipient} finds ${JSON.stringify(stored)}`, () => {
      expect(addressKey(stored)).toBe(addressKey(recipient));
      expect(found(recipient, stored)).toBe(true);
    });
  }

  it('does not ask for every address at a domain', () => {
    expect(found('x@example.test', 'other@example.test')).toBe(false);
    expect(found('asha.rao@gmail.com', 'someone@gmail.com')).toBe(false);
  });
});
