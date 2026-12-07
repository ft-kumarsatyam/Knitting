// Lever Postings API. workplaceType "unspecified" is Unknown; salaryRange is optional.
// Written from the documented format; never run against the live API.
import { type Fetcher } from 'src/discovery/http/fetcher';
import {
  type BoardContext,
  description,
  formatPay,
  jobCandidate,
  parseJson,
  unexpected,
} from 'src/discovery/sources/job-board';
import { cleanBlock, cleanLine, toIsoDate } from 'src/discovery/text';
import { type Candidate, type EmploymentType, type RemotePolicy } from 'src/discovery/types';
import { webLink } from 'src/discovery/urls';

const REMOTE: Record<string, RemotePolicy> = { remote: 'REMOTE', hybrid: 'HYBRID', onsite: 'ONSITE', 'on-site': 'ONSITE' };

// "commitment" is free text per company, so only unmistakable values are used.
const EMPLOYMENT: Record<string, EmploymentType> = {
  'full time': 'FULL_TIME',
  'full-time': 'FULL_TIME',
  fulltime: 'FULL_TIME',
  'part time': 'PART_TIME',
  'part-time': 'PART_TIME',
  contract: 'CONTRACT',
  contractor: 'CONTRACT',
  intern: 'INTERNSHIP',
  internship: 'INTERNSHIP',
};

export const parseLeverJobs = (body: string, context: BoardContext): Candidate[] => {
  const postings = parseJson(body, 'Lever');

  if (!Array.isArray(postings)) throw unexpected('Lever');

  return postings.flatMap((entry: any) => {
    const title = cleanLine(entry?.text);

    if (!title || typeof entry.id !== 'string') return [];

    const pay = entry.salaryRange;
    const interval = typeof pay?.interval === 'string' ? `(${pay.interval})` : undefined;

    return jobCandidate('LEVER', context, entry.id, {
      title,
      url: webLink(entry.hostedUrl),
      location: cleanLine(entry.categories?.location) || undefined,
      remotePolicy: REMOTE[String(entry.workplaceType).toLowerCase()] ?? 'UNKNOWN',
      employmentType: EMPLOYMENT[String(entry.categories?.commitment).toLowerCase()] ?? 'UNKNOWN',
      salaryRange: formatPay(pay?.currency, pay?.min, pay?.max, interval),
      description: cleanBlock(entry.descriptionPlain) || description(String(entry.description ?? '')),
      postedAt: toIsoDate(entry.createdAt),
    });
  });
};

export const fetchLeverJobs = async (fetcher: Fetcher, context: BoardContext): Promise<Candidate[]> => {
  const { body } = await fetcher.get(`https://api.lever.co/v0/postings/${context.handle}?mode=json`, {
    obeyRobots: false,
    accept: 'application/json',
  });

  return parseLeverJobs(body, context);
};
