// Ashby job posting API. isRemote is also true for hybrid jobs, so only workplaceType is used.
// Written from the documented format; never run against the live API.
import { type Fetcher } from 'src/discovery/http/fetcher';
import { type BoardContext, description, jobCandidate, parseJson, unexpected } from 'src/discovery/sources/job-board';
import { cleanBlock, cleanLine, toIsoDate } from 'src/discovery/text';
import { type Candidate, type EmploymentType, type RemotePolicy } from 'src/discovery/types';
import { webLink } from 'src/discovery/urls';

const REMOTE: Record<string, RemotePolicy> = { Remote: 'REMOTE', Hybrid: 'HYBRID', OnSite: 'ONSITE' };

const EMPLOYMENT: Record<string, EmploymentType> = {
  FullTime: 'FULL_TIME',
  PartTime: 'PART_TIME',
  Contract: 'CONTRACT',
  Intern: 'INTERNSHIP',
};

export const parseAshbyJobs = (body: string, context: BoardContext): Candidate[] => {
  const jobs = parseJson(body, 'Ashby')?.jobs;

  if (!Array.isArray(jobs)) throw unexpected('Ashby');

  return jobs.flatMap((entry: any) => {
    const title = cleanLine(entry?.title);
    const url = webLink(entry?.jobUrl);
    // The posting link is the stable identifier the response always carries.
    const id = url ? new URL(url).pathname.split('/').filter(Boolean).at(-1) : entry?.id;

    if (!title || !id || entry.isListed === false) return [];

    const shown = entry.shouldDisplayCompensationOnJobPostings !== false;

    return jobCandidate('ASHBY', context, String(id), {
      title,
      url,
      location: cleanLine(entry.location) || undefined,
      remotePolicy: REMOTE[entry.workplaceType] ?? 'UNKNOWN',
      employmentType: EMPLOYMENT[entry.employmentType] ?? 'UNKNOWN',
      salaryRange: (shown && cleanLine(entry.compensation?.scrapeableCompensationSalarySummary, 100)) || undefined,
      description: cleanBlock(entry.descriptionPlain) || description(String(entry.descriptionHtml ?? '')),
      postedAt: toIsoDate(entry.publishedAt),
    });
  });
};

export const fetchAshbyJobs = async (fetcher: Fetcher, context: BoardContext): Promise<Candidate[]> => {
  const { body } = await fetcher.get(
    `https://api.ashbyhq.com/posting-api/job-board/${context.handle}?includeCompensation=true`,
    { obeyRobots: false, accept: 'application/json' },
  );

  return parseAshbyJobs(body, context);
};
