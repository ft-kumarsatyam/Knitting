import { describe, expect, it } from 'vitest';

import { type CompanyEvidence, scoreCompanyPriority } from 'src/ai/scoring/company-priority';
import { type Candidate } from 'src/ai/scoring/types';

const candidate: Candidate = {
  profiles: [{ targetRoles: ['BACKEND'], targetMarkets: ['INDIA'], approvedForOutreach: true }],
  skills: [{ name: 'TypeScript', level: 'ADVANCED', approvedForOutreach: true }],
  work: [],
};
const now = new Date('2026-12-08T00:00:00Z');
const job = {
  name: 'Backend Engineer',
  listingState: 'ACTIVE',
  remotePolicy: 'REMOTE',
  location: 'Remote - India',
  skills: ['TypeScript', 'Kafka'],
};
const contact = {
  personName: 'Asha Rao',
  jobTitle: 'Talent partner',
  methodType: 'EMAIL',
  verificationState: 'VALID',
  source: 'PUBLIC_PAGE',
  address: 'asha@example.com',
};
const funding = { announcedAt: '2026-06-01', sourceUrl: 'https://example.com/news' };

const points = (company: Partial<CompanyEvidence>, key: string) =>
  scoreCompanyPriority(candidate, { jobs: [], contacts: [], ...company }, now).components.find((entry) => entry.key === key)!.points;

describe('company priority score', () => {
  it('adds the five signals', () => {
    const result = scoreCompanyPriority(candidate, { jobs: [job], contacts: [contact], funding }, now);

    expect(result.components.map((entry) => entry.points)).toEqual([35, 20, 20, 7.5, 10]);
    expect(result).toMatchObject({ score: 93, assessedPoints: 100, rulesVersion: 'company-priority-v1' });
    expect(result.components[3].explanation).toContain('Missing: Kafka');
  });

  it('gives nothing for what is unknown', () => {
    expect(scoreCompanyPriority(candidate, { jobs: [], contacts: [] }, now)).toMatchObject({ score: 0, assessedPoints: 0 });
    expect(points({ jobs: [{ ...job, listingState: 'UNKNOWN' }] }, 'openRole')).toBe(0);
    expect(points({ jobs: [{ ...job, remotePolicy: 'UNKNOWN' }] }, 'remote')).toBe(0);
  });

  it('needs remote eligibility to be explicit', () => {
    for (const location of ['', 'Remote', 'Remote - US', 'Anywhere in the US', 'Remote (not India)', 'Indiana']) {
      expect(points({ jobs: [{ ...job, location }] }, 'remote'), location).toBe(0);
    }
    for (const location of ['Worldwide', 'Remote (APAC)', 'Berlin or Remote in India']) {
      expect(points({ jobs: [{ ...job, location }] }, 'remote'), location).toBe(20);
    }
  });

  it('counts funding only when dated, sourced and recent', () => {
    expect(points({ funding: { ...funding, sourceUrl: '' } }, 'funding')).toBe(0);
    expect(points({ funding: { ...funding, announcedAt: 'last spring' } }, 'funding')).toBe(0);
    expect(points({ funding: { ...funding, announcedAt: '2025-01-01' } }, 'funding')).toBe(0);
    expect(points({ funding: { ...funding, announcedAt: '2027-01-01' } }, 'funding')).toBe(0);
  });

  it('ignores contacts that must not or cannot be written to', () => {
    for (const change of [
      { contactStatus: 'DO_NOT_CONTACT' },
      { source: 'PATTERN_GUESS' },
      { verificationState: 'INVALID' },
      { methodType: 'PROFILE_LINK' },
      { jobTitle: 'Accountant' },
    ]) {
      expect(points({ contacts: [{ ...contact, ...change }] }, 'contact')).toBe(0);
    }

    const inbox = { methodType: 'EMAIL', source: 'PUBLIC_PAGE', verificationState: 'ROLE_BASED', address: 'careers@example.com' };

    expect(points({ contacts: [inbox] }, 'contact')).toBe(10);
  });
});
