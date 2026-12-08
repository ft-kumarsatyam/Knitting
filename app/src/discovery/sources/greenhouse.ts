// Greenhouse Job Board API. It has no remote flag and no employment type; pay is only in the
// single-job call. Written from the documented format; never run against the live API.
import { type Fetcher } from 'src/discovery/http/fetcher';
import {
  type BoardContext,
  description,
  formatPay,
  jobCandidate,
  parseJson,
  statedRemotePolicy,
  unexpected,
} from 'src/discovery/sources/job-board';
import { cleanLine, decodeEntities, toIsoDate } from 'src/discovery/text';
import { type Candidate } from 'src/discovery/types';
import { webLink } from 'src/discovery/urls';

const API = 'https://boards-api.greenhouse.io/v1/boards';

export const parseGreenhouseJobs = (body: string, context: BoardContext): Candidate[] => {
  const jobs = parseJson(body, 'Greenhouse')?.jobs;

  if (!Array.isArray(jobs)) throw unexpected('Greenhouse');

  return jobs.flatMap((entry: any) => {
    const title = cleanLine(entry?.title);

    if (!title || (typeof entry.id !== 'number' && typeof entry.id !== 'string')) return [];

    const location = cleanLine(entry.location?.name) || undefined;

    return jobCandidate('GREENHOUSE', context, String(entry.id), {
      title,
      url: webLink(entry.absolute_url),
      location,
      remotePolicy: statedRemotePolicy(`${location ?? ''} | ${title}`),
      employmentType: 'UNKNOWN',
      // The content field is HTML written as entities.
      description: description(decodeEntities(String(entry.content ?? ''))),
      // updated_at is not when the job was posted, so it is not used.
      postedAt: toIsoDate(entry.first_published),
    });
  });
};

export const fetchGreenhouseJobs = async (fetcher: Fetcher, context: BoardContext): Promise<Candidate[]> => {
  const { body } = await fetcher.get(`${API}/${context.handle}/jobs?content=true`, {
    obeyRobots: false,
    accept: 'application/json',
  });

  return parseGreenhouseJobs(body, context);
};

export const parseGreenhousePay = (body: string): string | undefined => {
  const ranges = parseJson(body, 'Greenhouse')?.pay_input_ranges;

  if (!Array.isArray(ranges)) return undefined;

  const texts = ranges.flatMap((range: any) => {
    const cents = (value: unknown) => (typeof value === 'number' ? value / 100 : undefined);
    const pay = formatPay(range?.currency_type, cents(range?.min_cents), cents(range?.max_cents));
    const title = cleanLine(range?.title, 60);

    return pay ? [title ? `${title}: ${pay}` : pay] : [];
  });

  return texts.length > 0 ? cleanLine(texts.join('; ')) : undefined;
};

const MAX_PAY_REQUESTS = 25;

// One request per job, so only for jobs about to be saved. A failure leaves pay empty.
export const addGreenhousePay = async (fetcher: Fetcher, jobs: { externalKey?: string; salaryRange?: string }[]) => {
  const wanted = jobs
    .flatMap((job) => {
      const [kind, handle, id] = job.externalKey?.split(':') ?? [];

      return kind === 'greenhouse' && /^\d+$/.test(id ?? '') && /^[A-Za-z0-9_.-]+$/.test(handle) ? [{ job, handle, id }] : [];
    })
    .slice(0, MAX_PAY_REQUESTS);

  for (const { job, handle, id } of wanted) {
    try {
      const { body } = await fetcher.get(`${API}/${handle}/jobs/${id}?pay_transparency=true`, {
        obeyRobots: false,
        accept: 'application/json',
      });
      const pay = parseGreenhousePay(body);

      if (pay) job.salaryRange = pay;
    } catch {
      // Missing pay is shown as empty, never guessed.
    }
  }
};
