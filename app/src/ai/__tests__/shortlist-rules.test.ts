// The shortlist puts companies in order by the rule scores first, and asks the model only to settle
// the order inside a band of 10 points. Claude is a stand-in: these show what Knitting does with its
// answers, not how well a real model ranks.
import { describe, expect, it } from 'vitest';

import { type AiRequest } from 'src/ai/client';
import { TRIAGE_MODEL } from 'src/ai/cost';
import { guardAiClient } from 'src/ai/crm';
import { readAiSettings } from 'src/ai/settings';
import { byRules, RULE_BAND, rulesFor, startShortlist } from 'src/ai/shortlist';
import { readShortlistSettings } from 'src/ai/shortlist-settings';
import { answer, fakeAi, KEY, NOW, setUp } from 'src/ai/__tests__/fake';

const NEW = '2026-12-07T06:00:00.000Z';
const PROFILE = [{ id: 'profile-1', name: 'Dev', approvedForOutreach: true, targetRoles: ['BACKEND'], targetMarkets: [], targetSeniority: '' }];

// Company n has one new job, one person and one checked address. Jobs are named by `titles`.
const world = (titles: string[]) => {
  const numbers = titles.map((_title, at) => at + 1);

  return {
    candidateProfiles: PROFILE,
    companies: numbers.map((n) => ({ id: `c${n}`, name: `Company ${n}`, createdAt: NEW })),
    jobOpenings: numbers.map((n) => ({
      id: `j${n}`,
      companyId: `c${n}`,
      name: titles[n - 1],
      description: 'APIs in TypeScript.',
      listingState: 'ACTIVE',
      firstSeenAt: NEW,
    })),
    people: numbers.map((n) => ({ id: `p${n}`, companyId: `c${n}`, name: { firstName: `Name${n}`, lastName: 'Rao' } })),
    contactMethods: numbers.map((n) => ({
      id: `m${n}`,
      personId: `p${n}`,
      name: `person${n}@company${n}.example`,
      methodType: 'EMAIL',
      verificationState: 'VALID',
      source: 'PUBLIC_PAGE',
    })),
  };
};

// Answers a ranking with the fit given for each company, 50 for the rest, and counts the rankings.
const claude = (fit: Record<string, number> = {}) => {
  let rankings = 0;
  const ai = fakeAi((request: AiRequest) => {
    const properties = Object.keys((request.schema as any).properties);

    if (!properties.includes('ranking')) throw new Error('only the ranking should be asked in these tests');

    rankings += 1;

    return answer(
      {
        ranking: JSON.parse(request.user).companies.map((company: any) => ({
          id: company.id,
          fit: fit[company.company] ?? 50,
          reason: 'fits',
        })),
      },
      { model: TRIAGE_MODEL },
    );
  });

  return { ...ai, rankings: () => rankings };
};

const start = async (titles: string[], { fit, count }: { fit?: Record<string, number>; count: number }) => {
  const ai = claude(fit);
  const set = setUp({ changes: world(titles), ai, settings: { KNITTING_CLAUDE_API_KEY: KEY } });
  const run = await startShortlist(
    {
      client: guardAiClient(set.client),
      settings: readAiSettings(set.dependencies.settings),
      ai: set.claude.ai,
      now: () => NOW,
    },
    readShortlistSettings(set.dependencies.settings),
    { count },
  );

  return { run, set, ai };
};

describe('putting companies in order', () => {
  const entry = (name: string, rules: number | undefined, fit?: number, suspicious = false) => ({ name, rules, fit, suspicious });
  const names = (entries: ReturnType<typeof entry>[]) => byRules(entries).map((item) => item.name);

  it('puts a higher band first, whatever the model thinks', () => {
    expect(names([entry('low', 39, 100), entry('high', 41, 0)])).toEqual(['high', 'low']);
    expect(names([entry('a', 70, 0), entry('b', 20, 100), entry('c', 45, 50)])).toEqual(['a', 'c', 'b']);
  });

  it('lets the model decide inside a band, and the score only after that', () => {
    expect(RULE_BAND).toBe(10);
    expect(names([entry('a', 44, 10), entry('b', 41, 90)])).toEqual(['b', 'a']);
    expect(names([entry('a', 41, 50), entry('b', 48, 50)])).toEqual(['b', 'a']);
  });

  it('keeps the given order when nothing tells them apart, and treats a missing score as 0', () => {
    expect(names([entry('first', 30, 50), entry('second', 30, 50), entry('third', undefined, 50)])).toEqual(['first', 'second', 'third']);
    expect(names([entry('none', undefined), entry('some', 15)])).toEqual(['some', 'none']);
  });

  it('puts text that gives orders last, however well it scored', () => {
    expect(names([entry('hostile', 100, 100, true), entry('plain', 0, 0)])).toEqual(['plain', 'hostile']);
  });
});

describe('scoring one company', () => {
  const candidate = {
    profiles: [{ targetRoles: ['BACKEND'], targetMarkets: [], targetSeniority: '', approvedForOutreach: true }],
    skills: [{ name: 'TypeScript', level: 'PROFICIENT', approvedForOutreach: true, showOnProfile: true }],
    work: [],
  };
  const job = { name: 'Backend Engineer', description: 'APIs in TypeScript.', listingState: 'ACTIVE', remotePolicy: 'REMOTE', location: 'Worldwide' };

  it('earns points only for what is known, and says which', () => {
    const { rules, why } = rulesFor(candidate, [job], [], NOW);

    expect(rules).toBeGreaterThan(0);
    expect(why).toContain(`Rules ${rules}/100`);
    expect(why).toContain('Open role matching your targets 35/35');
    expect(why).not.toContain('Funding');
  });

  it('gives 0 and says nothing was earned when nothing is known', () => {
    const { rules, why } = rulesFor({ profiles: [], skills: [], work: [] }, [{ name: 'Office Manager' }], [], NOW);

    expect(rules).toBe(0);
    expect(why).toContain('Nothing known earned a point');
  });

  it('does not count a profile, skill or job that is not approved or active', () => {
    const unapproved = { ...candidate, profiles: [{ ...candidate.profiles[0], approvedForOutreach: false }] };
    const closed = { ...job, listingState: 'CLOSED' };

    expect(rulesFor(unapproved, [job], [], NOW).why).not.toContain('Open role matching your targets 35/35');
    expect(rulesFor(candidate, [closed], [], NOW).why).not.toContain('Open role matching your targets 35/35');
  });

  it('never throws on records with missing or odd values', () => {
    const odd = [{}, { name: null, description: null, skills: 'not a list', location: 7 }, null];

    expect(() => rulesFor(candidate, odd as any[], [{ address: null, jobTitle: 7 as any }], NOW)).not.toThrow();
    expect(rulesFor(candidate, odd as any[], [], NOW).why).not.toContain('could not score');
  });

  it('keeps the points of the good jobs when another job record is odd', () => {
    const alone = rulesFor(candidate, [job], [], NOW);

    for (const bad of [null, { skills: [5, null] }, { description: { not: 'text' } }, { name: 12, location: ['x'] }]) {
      expect(rulesFor(candidate, [job, bad], [], NOW).rules, JSON.stringify(bad)).toBeGreaterThanOrEqual(Math.floor(alone.rules / 2));
      expect(rulesFor(candidate, [bad, job], [], NOW).why).toContain('Open role matching your targets 35/35');
    }
  });

  it('scores a company with very many jobs, skills and text quickly', () => {
    const many = Array.from({ length: 100 }, (_unused, at) => ({
      ...job,
      name: `Backend Engineer ${at}`,
      skills: Array.from({ length: 500 }, (_skill, index) => `Skill${at}-${index}`),
      description: 'We use TypeScript and Postgres. '.repeat(2000),
    }));
    const started = performance.now();

    expect(rulesFor(candidate, many, [], NOW).rules).toBeGreaterThan(0);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('a shortlist run', () => {
  const titles = ['Office Manager', 'Office Manager', 'Backend Engineer', 'Office Manager', 'Office Manager'];

  it('chooses the company the rules like over the ones the model likes', async () => {
    const { run, ai } = await start(titles, { count: 1, fit: { 'Company 1': 99, 'Company 2': 98, 'Company 4': 97, 'Company 5': 96 } });

    expect(ai.rankings()).toBe(1);
    expect(run.items.map((item) => item.company)).toEqual(['Company 3']);
    expect(run.items[0].rules).toBeGreaterThan(0);
    expect(run.items[0].why).toContain('Open role matching your targets');
  });

  it('lets the model break a tie between companies the rules score alike', async () => {
    const { run } = await start(Array(5).fill('Backend Engineer'), { count: 2, fit: { 'Company 4': 95, 'Company 2': 90 } });

    expect(run.items.map((item) => item.company)).toEqual(['Company 4', 'Company 2']);
    expect(run.items.map((item) => item.fit)).toEqual([95, 90]);
    // The same rules for each, so the model's answer is what separated them.
    expect(new Set(run.items.map((item) => item.rules)).size).toBe(1);
  });

  it('orders by the rules without asking the model when there is nothing to choose out of', async () => {
    const { run, ai } = await start(['Office Manager', 'Backend Engineer'], { count: 3 });

    expect(ai.rankings()).toBe(0);
    expect(run.items.map((item) => item.company)).toEqual(['Company 2', 'Company 1']);
  });

  it('keeps the rule score out of what is sent to the model', async () => {
    const { set } = await start(titles, { count: 1 });
    const sent = set.claude.requests.map((request) => request.user).join('\n');

    expect(sent).not.toContain('Rules ');
    expect(sent).not.toContain('person3@company3.example');
  });

  it('shows the reasons in the run report the owner reads', async () => {
    const { run, set } = await start(titles, { count: 1 });

    expect(set.tables.shortlistRuns[0].report).toContain('[Rules ');
    expect(JSON.parse(set.tables.shortlistRuns[0].items).items[0].why).toBe(run.items[0].why);
  });

  it('does not count a published inbox the shortlist would never use', async () => {
    const roleBased = { ...world(['Backend Engineer']), contactMethods: [{ id: 'm1', personId: 'p1', name: 'careers@company1.example', methodType: 'EMAIL', verificationState: 'ROLE_BASED', source: 'PUBLIC_PAGE' }] };
    const set = setUp({ changes: roleBased, ai: claude(), settings: { KNITTING_CLAUDE_API_KEY: KEY } });
    const { findCandidates } = await import('src/ai/shortlist');
    const found = await findCandidates({ client: guardAiClient(set.client), settings: readAiSettings(set.dependencies.settings), ai: set.claude.ai, now: () => NOW });

    // It is not reachable, so the company is not a candidate at all.
    expect(found.candidates).toEqual([]);
  });

  it('still shortlists when the profile cannot be read for the scores', async () => {
    const ai = claude();
    const set = setUp({ changes: world(titles), ai, settings: { KNITTING_CLAUDE_API_KEY: KEY } });
    const guarded = guardAiClient(set.client);
    // Only the first read of the profile fails: the scores read it before anything else does.
    let failed = false;
    const failing = {
      ...guarded,
      query: async (selection: any) => {
        if (Object.keys(selection)[0] === 'candidateProfiles' && !failed) {
          failed = true;

          throw new Error('the CRM did not answer');
        }

        return guarded.query(selection);
      },
    };
    const run = await startShortlist(
      { client: failing as typeof guarded, settings: readAiSettings(set.dependencies.settings), ai: set.claude.ai, now: () => NOW },
      readShortlistSettings(set.dependencies.settings),
      // As many as there are companies, so the model is not asked to rank (that read has its own handling).
      { count: 5 },
    );

    expect(run.note).toBe('Chose 5 of 5 new companies.');
    expect(run.items).toHaveLength(5);
    expect(run.items.every((item) => item.rules === 0)).toBe(true);
  });
});
