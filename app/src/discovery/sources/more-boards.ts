// Recruitee, Workable and SmartRecruiters: the public listing of one company's board. Written from
// one answer of each, read on 8 December 2026.
import { type Fetcher, SourceError } from 'src/discovery/http/fetcher';
import {
  type BoardContext,
  description,
  formatPay,
  jobCandidate,
  parseJson,
  unexpected,
} from 'src/discovery/sources/job-board';
import { cleanLine, toIsoDate } from 'src/discovery/text';
import { type Candidate, type EmploymentType, type RemotePolicy } from 'src/discovery/types';
import { webLink } from 'src/discovery/urls';

const OPTIONS = { obeyRobots: false, accept: 'application/json' };

// "fulltime_permanent", "Full-time" and "Full Time" are one thing. Anything else is not guessed.
const employment = (value: unknown): EmploymentType => {
  const word = String(value ?? '').toLowerCase().replace(/[\s_-]+/g, '');

  if (word.startsWith('fulltime')) return 'FULL_TIME';
  if (word.startsWith('parttime')) return 'PART_TIME';
  if (word.startsWith('contract')) return 'CONTRACT';

  return word.startsWith('intern') ? 'INTERNSHIP' : 'UNKNOWN';
};

// Used only when the board states exactly one.
const only = (flags: Partial<Record<RemotePolicy, unknown>>): RemotePolicy => {
  const stated = (Object.keys(flags) as RemotePolicy[]).filter((key) => flags[key] === true);

  return stated.length === 1 ? stated[0] : 'UNKNOWN';
};

const place = (...parts: unknown[]) => cleanLine(parts.filter((part) => typeof part === 'string' && part).join(', ')) || undefined;

export const parseRecruiteeJobs = (body: string, context: BoardContext): Candidate[] => {
  const offers = parseJson(body, 'Recruitee')?.offers;

  if (!Array.isArray(offers)) throw unexpected('Recruitee');

  return offers.flatMap((offer: any) => {
    const title = cleanLine(offer?.title);

    if (!title || !offer.id) return [];

    const pay = offer.salary;

    return jobCandidate('RECRUITEE', context, String(offer.id), {
      title,
      url: webLink(offer.careers_url),
      location: cleanLine(offer.location) || undefined,
      remotePolicy: only({ REMOTE: offer.remote, HYBRID: offer.hybrid, ONSITE: offer.on_site }),
      employmentType: employment(offer.employment_type_code),
      salaryRange: formatPay(pay?.currency, Number(pay?.min) || undefined, Number(pay?.max) || undefined, pay?.period),
      description: description(`${offer.description ?? ''}${offer.requirements ?? ''}`),
      postedAt: toIsoDate(offer.published_at),
    });
  });
};

export const fetchRecruiteeJobs = async (fetcher: Fetcher, context: BoardContext): Promise<Candidate[]> =>
  parseRecruiteeJobs((await fetcher.get(`https://${context.handle}.recruitee.com/api/offers/`, OPTIONS)).body, context);

export const parseWorkableJobs = (body: string, context: BoardContext): Candidate[] => {
  const jobs = parseJson(body, 'Workable')?.jobs;

  if (!Array.isArray(jobs)) throw unexpected('Workable');

  return jobs.flatMap((job: any) => {
    const title = cleanLine(job?.title);

    if (!title || typeof job.shortcode !== 'string') return [];

    return jobCandidate('WORKABLE', context, job.shortcode, {
      title,
      url: webLink(job.url),
      location: place(job.city, job.country),
      // "telecommuting: false" does not say onsite.
      remotePolicy: job.telecommuting === true ? 'REMOTE' : 'UNKNOWN',
      employmentType: employment(job.employment_type),
      description: description(String(job.description ?? '')),
      postedAt: toIsoDate(job.published_on),
    });
  });
};

export const fetchWorkableJobs = async (fetcher: Fetcher, context: BoardContext): Promise<Candidate[]> =>
  parseWorkableJobs(
    (await fetcher.get(`https://apply.workable.com/api/v1/widget/accounts/${context.handle}?details=true`, OPTIONS)).body,
    context,
  );

const SMARTRECRUITERS_PAGE = 100;
const SMARTRECRUITERS_MAX_PAGES = 10;

export const parseSmartRecruitersPage = (body: string, context: BoardContext) => {
  const answer = parseJson(body, 'SmartRecruiters');

  if (!Array.isArray(answer?.content) || typeof answer.totalFound !== 'number') throw unexpected('SmartRecruiters');

  const candidates = answer.content.flatMap((posting: any) => {
    const title = cleanLine(posting?.name);

    if (!title || typeof posting.id !== 'string') return [];

    const where = posting.location;

    // The list has no job description.
    return jobCandidate('SMARTRECRUITERS', context, posting.id, {
      title,
      url: webLink(`https://jobs.smartrecruiters.com/${context.handle}/${encodeURIComponent(posting.id)}`),
      location: place(where?.city, typeof where?.country === 'string' ? where.country.toUpperCase() : undefined),
      remotePolicy: only({ REMOTE: where?.remote, HYBRID: where?.hybrid }),
      employmentType: employment(posting.typeOfEmployment?.label),
      postedAt: toIsoDate(posting.releasedDate),
    });
  }) as Candidate[];

  return { candidates, total: answer.totalFound as number };
};

// Every page, or nothing: saved jobs missing from the listing are marked closed.
export const fetchSmartRecruitersJobs = async (fetcher: Fetcher, context: BoardContext): Promise<Candidate[]> => {
  const all: Candidate[] = [];

  for (let page = 0; page < SMARTRECRUITERS_MAX_PAGES; page++) {
    const url = `https://api.smartrecruiters.com/v1/companies/${context.handle}/postings?limit=${SMARTRECRUITERS_PAGE}&offset=${page * SMARTRECRUITERS_PAGE}`;
    const { candidates, total } = parseSmartRecruitersPage((await fetcher.get(url, OPTIONS)).body, context);

    all.push(...candidates);

    if ((page + 1) * SMARTRECRUITERS_PAGE >= total) return all;
  }

  throw new SourceError('too large', 'This SmartRecruiters board lists more than 1,000 jobs, which Knitting does not read.');
};
