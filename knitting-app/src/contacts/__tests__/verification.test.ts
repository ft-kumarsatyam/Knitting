import { describe, expect, it, vi } from 'vitest';

import application from 'src/application.config';
import { initialVerificationState, isEmailSyntax } from 'src/contacts/address';
import { configuredVerifiers } from 'src/contacts/providers';
import { hunterVerifier } from 'src/contacts/providers/hunter';
import { reacherVerifier } from 'src/contacts/providers/reacher';
import {
  decideVerification,
  type EmailVerifier,
  type VerificationOutcome,
  verifyContactMethod,
} from 'src/contacts/verification';
import contactMethodObject from 'src/objects/contact-method.object';
import { fakeCrm } from 'src/discovery/__tests__/fake-crm';
import { getContactMethodCorrections } from 'src/utils/check-contact-method';

const NOW = new Date('2026-12-08T04:00:00.000Z');
const ADDRESS = 'asha@acme.example';

const says = (provider: string, state: VerificationOutcome['state']): VerificationOutcome => ({
  provider,
  state,
  reason: state.toLowerCase(),
  checkedAt: NOW.toISOString(),
});

const verifier = (name: string, state: VerificationOutcome['state']): EmailVerifier => ({
  name,
  verify: async () => says(name, state),
});

const answering = (status: number, body: unknown) =>
  vi.fn(async () => new Response(status === 204 ? null : JSON.stringify(body), { status }));

describe('local address checks', () => {
  it.each(['a@b.example', 'a.b+c@sub.acme.co.in', "o'neil@acme.example"])('accepts the shape of %s', (address) => {
    expect(isEmailSyntax(address)).toBe(true);
  });

  it.each(['a@b', 'a b@c.example', '.a@c.example', 'a..b@c.example', 'a@@c.example', 'a@c.example>'])('rejects %s', (address) => {
    expect(isEmailSyntax(address)).toBe(false);
  });

  it('never starts an address as Valid', () => {
    expect(initialVerificationState(ADDRESS)).toBe('UNVERIFIED');
    expect(initialVerificationState('careers@acme.example')).toBe('ROLE_BASED');
    expect(initialVerificationState('x@mailinator.com')).toBe('DISPOSABLE');
  });
});

describe('deciding a state', () => {
  it('accepts agreeing Valid answers for an address that was not guessed', () => {
    expect(decideVerification(ADDRESS, 'USER_IMPORT', [says('a', 'VALID'), says('b', 'VALID')])).toMatchObject({
      state: 'VALID',
      provider: 'a, b',
      verifiedAt: NOW.toISOString(),
    });
  });

  it.each([
    [['VALID', 'INVALID'], 'UNKNOWN'],
    [['VALID', 'UNKNOWN'], 'UNKNOWN'],
    [['VALID', 'RISKY'], 'RISKY'],
    [['VALID', 'CATCH_ALL'], 'RISKY'],
    [['INVALID', 'RISKY'], 'UNKNOWN'],
    [['INVALID', 'UNKNOWN'], 'INVALID'],
    [['RISKY', 'CATCH_ALL'], 'CATCH_ALL'],
    [['UNKNOWN', 'DISPOSABLE'], 'DISPOSABLE'],
  ] as const)('turns %j into %s', (states, expected) => {
    const outcomes = states.map((state, at) => says(`p${at}`, state));

    expect(decideVerification(ADDRESS, 'OTHER', outcomes)?.state).toBe(expected);
  });

  it('never calls a guessed address Valid, however many checkers accept it', () => {
    const decision = decideVerification(ADDRESS, 'PATTERN_GUESS', [says('a', 'VALID'), says('b', 'VALID')]);

    expect(decision?.state).toBe('RISKY');
    expect(decision?.reason).toContain('guessed address is never Valid');
  });

  it('never calls a shared mailbox Valid', () => {
    expect(decideVerification('jobs@acme.example', 'PUBLIC_PAGE', [says('a', 'VALID')])?.state).toBe('ROLE_BASED');
  });

  it('agrees with the check the CRM runs after every save', () => {
    for (const source of ['PUBLIC_PAGE', 'PATTERN_GUESS']) {
      const decision = decideVerification(ADDRESS, source, [says('a', 'VALID')])!;

      expect(
        getContactMethodCorrections({
          name: ADDRESS,
          source,
          verificationState: decision.state,
          verificationProvider: decision.provider,
          verifiedAt: decision.verifiedAt,
          verifiedAddress: ADDRESS,
        }),
      ).toEqual({});
    }
  });
});

describe('checking a saved address', () => {
  const crm = (record: object) =>
    fakeCrm({ contactMethods: [{ id: 'm1', name: ADDRESS, methodType: 'EMAIL', source: 'OTHER', verificationState: 'UNVERIFIED', ...record }] });

  it('records who checked, when and why', async () => {
    const { client, tables } = crm({});

    await verifyContactMethod(client, 'm1', [verifier('reacher', 'VALID')], NOW);

    expect(tables.contactMethods[0]).toMatchObject({
      verificationState: 'VALID',
      verificationProvider: 'reacher',
      verificationReason: 'reacher: valid',
      verifiedAt: NOW.toISOString(),
      lastCheckedAt: NOW.toISOString(),
      verifiedAddress: ADDRESS,
    });
  });

  // Changes the saved address while the checker is still answering.
  const editsDuringCheck = (record: { name: string }, name: string): EmailVerifier => ({
    name: 'reacher',
    verify: async () => {
      record.name = name;

      return says('reacher', 'VALID');
    },
  });

  it('writes nothing when the address changed while it was being checked', async () => {
    const { client, tables, calls } = crm({});

    const result = await verifyContactMethod(client, 'm1', [editsDuringCheck(tables.contactMethods[0], 'other@acme.example')], NOW);

    expect(result.state).toBe('UNVERIFIED');
    expect(result.errors.join(' ')).toContain('changed while it was being checked');
    expect(calls.filter((call) => call.startsWith('update'))).toEqual([]);
    expect(tables.contactMethods[0]).not.toHaveProperty('verifiedAddress');
  });

  it('records the address it asked about when only the capitals changed meanwhile', async () => {
    const { client, tables } = crm({});

    await verifyContactMethod(client, 'm1', [editsDuringCheck(tables.contactMethods[0], 'Asha@Acme.example')], NOW);

    expect(tables.contactMethods[0]).toMatchObject({ verificationState: 'VALID', verifiedAddress: ADDRESS });
  });

  it('judges by the record as it is when the answer arrives', async () => {
    const { client, tables } = crm({});
    const guessedMeanwhile: EmailVerifier = {
      name: 'reacher',
      verify: async () => {
        tables.contactMethods[0].source = 'PATTERN_GUESS';

        return says('reacher', 'VALID');
      },
    };

    expect((await verifyContactMethod(client, 'm1', [guessedMeanwhile], NOW)).state).toBe('RISKY');
  });

  it('downgrades when the answer disagrees with an earlier check', async () => {
    const { client, tables } = crm({ verificationState: 'VALID', verificationProvider: 'me', verifiedAt: NOW.toISOString() });

    await verifyContactMethod(client, 'm1', [verifier('reacher', 'INVALID')], NOW);

    expect(tables.contactMethods[0].verificationState).toBe('UNKNOWN');
  });

  it('changes nothing when no checker is set up or none can answer', async () => {
    const { client, tables, calls } = crm({});
    const broken: EmailVerifier = { name: 'hunter', verify: async () => Promise.reject(new Error('rate limited')) };

    expect((await verifyContactMethod(client, 'm1', configuredVerifiers({}), NOW)).errors).toEqual([
      'No address checker is set up.',
    ]);
    expect((await verifyContactMethod(client, 'm1', [broken], NOW)).errors).toEqual(['hunter: rate limited']);
    expect(calls.filter((call) => call.startsWith('update'))).toEqual([]);
    expect(tables.contactMethods[0].verificationState).toBe('UNVERIFIED');
  });
});

// The responses below are hand-written from each service's documented format.
// No real service was called, so live behaviour is untested.
describe('Reacher adapter (hand-written responses)', () => {
  const safe = {
    input: ADDRESS,
    is_reachable: 'safe',
    misc: { is_disposable: false, is_role_account: false },
    mx: { accepts_mail: true },
    smtp: { is_catch_all: false, is_deliverable: true },
    syntax: { is_valid_syntax: true },
  };
  const check = (body: unknown, status = 200) =>
    reacherVerifier({ url: 'http://127.0.0.1:8080/', secret: 's', fetch: answering(status, body), now: () => NOW }).verify(ADDRESS);

  it.each([
    [safe, 'VALID'],
    [{ ...safe, smtp: { is_catch_all: true } }, 'CATCH_ALL'],
    [{ ...safe, misc: { is_disposable: true } }, 'DISPOSABLE'],
    [{ ...safe, misc: { is_role_account: true } }, 'ROLE_BASED'],
    [{ ...safe, is_reachable: 'invalid' }, 'INVALID'],
    [{ ...safe, is_reachable: 'risky' }, 'RISKY'],
    [{ ...safe, is_reachable: 'unknown' }, 'UNKNOWN'],
  ])('maps an answer to %#: %s', async (body, state) => {
    expect((await check(body)).state).toBe(state);
  });

  it('reports a failure instead of a state', async () => {
    await expect(check({}, 500)).rejects.toThrow('HTTP 500');
    await expect(check({ nonsense: true })).rejects.toThrow('could not be read');
  });
});

describe('Hunter adapter (hand-written responses)', () => {
  const valid = { data: { status: 'valid', result: 'deliverable', score: 97, accept_all: false, disposable: false } };
  const check = (body: unknown, status = 200) => {
    const fetch = answering(status, body);

    return { fetch, result: hunterVerifier({ apiKey: 'test-key', fetch, now: () => NOW }).verify(ADDRESS) };
  };

  it('keeps the key out of the address and keeps the score', async () => {
    const { fetch, result } = check(valid);

    expect(await result).toMatchObject({ state: 'VALID', confidence: 97 });

    const [url, options] = fetch.mock.calls[0] as unknown as [string, RequestInit];

    expect(url).toBe('https://api.hunter.io/v2/email-verifier?email=asha%40acme.example');
    expect(options.headers).toEqual({ 'X-API-KEY': 'test-key' });
  });

  it.each([
    [{ status: 'invalid' }, 'INVALID'],
    [{ status: 'accept_all' }, 'CATCH_ALL'],
    [{ status: 'disposable' }, 'DISPOSABLE'],
    [{ status: 'webmail' }, 'UNKNOWN'],
    [{ status: 'unknown' }, 'UNKNOWN'],
    [{ status: 'valid', result: 'risky' }, 'RISKY'],
  ])('maps %j to %s', async (data, state) => {
    expect((await check({ data }).result).state).toBe(state);
  });

  it.each([
    [202, 'still checking'],
    [401, 'key was refused'],
    [429, 'usage limit'],
  ])('explains HTTP %d', async (status, message) => {
    await expect(check({}, status).result).rejects.toThrow(message);
  });
});

describe('verification colours', () => {
  it('follow the meaning, not the option order', () => {
    const field = contactMethodObject.config.fields.find(({ name }) => name === 'verificationState') as any;

    expect(Object.fromEntries(field.options.map(({ value, color }: any) => [value, color]))).toEqual({
      VALID: 'green',
      UNVERIFIED: 'gray',
      UNKNOWN: 'gray',
      RISKY: 'orange',
      CATCH_ALL: 'orange',
      ROLE_BASED: 'yellow',
      INVALID: 'red',
      DISPOSABLE: 'red',
    });
  });
});

describe('checker settings', () => {
  const variables = (application.config as any).applicationVariables;

  it.each([
    ['REACHER_URL', false],
    ['REACHER_SECRET', true],
    ['HUNTER_API_KEY', true],
  ])('declares %s, empty, secret: %s', (name, isSecret) => {
    expect(variables[name]).toMatchObject({ isSecret });
    expect(variables[name].value ?? '').toBe('');
    expect(variables[name].universalIdentifier).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('passes the SDK checks', () => {
    expect(application.errors).toEqual([]);
  });

  it('uses no checker while they are empty or blank', () => {
    expect(configuredVerifiers({ REACHER_URL: '', REACHER_SECRET: '', HUNTER_API_KEY: '' })).toEqual([]);
    expect(configuredVerifiers({ REACHER_URL: '  ', HUNTER_API_KEY: ' ' })).toEqual([]);
    expect(configuredVerifiers({ REACHER_URL: 'http://reacher:8080', HUNTER_API_KEY: 'k' }).map(({ name }) => name)).toEqual([
      'reacher',
      'hunter',
    ]);
  });
});
