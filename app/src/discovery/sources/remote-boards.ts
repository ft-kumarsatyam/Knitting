// Remote OK, Remotive, Himalayas, Jobicy, Arbeitnow, Working Nomads and We Work Remotely: job boards
// with a public API or feed. Written from one answer of each, read on 8 December 2026. The terms of
// the first five were read then; those of the last two were not.
//
// All require a link back to their own listing and their name as the source, so only their own
// links are kept and every record says where it came from. run.ts allows one request per 6 hours
// for each. Arbeitnow is not a remote-only board.
import { type Fetcher } from 'src/discovery/http/fetcher';
import { tag } from 'src/discovery/sources/funding-feed';
import { isRole } from 'src/discovery/sources/hacker-news';
import { description, formatPay, parseJson, statedRemotePolicy, unexpected } from 'src/discovery/sources/job-board';
import { cleanLine, htmlToText, MAX_PAGE_CHARACTERS, toIsoDate, xmlElements } from 'src/discovery/text';
import { type Candidate, type EmploymentType, type Origin, type RemotePolicy } from 'src/discovery/types';
import { hostOf } from 'src/discovery/urls';

export const REMOTE_OK_URL = 'https://remoteok.com/api';
export const REMOTIVE_URL = 'https://remotive.com/api/remote-jobs';
// Himalayas gives at most 20 jobs a request, so this is the newest 20 matching "engineer".
export const HIMALAYAS_URL = 'https://himalayas.app/jobs/api/search?q=engineer&sort=recent';
export const JOBICY_URL = 'https://jobicy.com/api/jobs?count=100&industry=engineering';
export const ARBEITNOW_URL = 'https://www.arbeitnow.com/api/job-board-api';
export const WORKING_NOMADS_URL = 'https://www.workingnomads.com/api/exposed_jobs/';
export const WE_WORK_REMOTELY_URL = 'https://weworkremotely.com/categories/remote-programming-jobs.rss';

// Remote OK ends descriptions with an anti-spam request carrying a code made from the caller's address.
const SPAM_TRAP = /(?:<br\s*\/?>\s*)*Please mention the word \*\*[\s\S]*$/i;

const EMPLOYMENT: Record<string, EmploymentType> = {
  full_time: 'FULL_TIME',
  part_time: 'PART_TIME',
  contract: 'CONTRACT',
  internship: 'INTERNSHIP',
  contractor: 'CONTRACT',
  intern: 'INTERNSHIP',
};

// "Full Time", "full-time" and "full_time" are one thing. Two different terms are not guessed between.
const employment = (stated: unknown): EmploymentType => {
  const known = new Set(
    [stated].flat().flatMap((value) => EMPLOYMENT[String(value).toLowerCase().replace(/[\s-]+/g, '_')] ?? []),
  );

  return known.size === 1 ? [...known][0] : 'UNKNOWN';
};

const UNCLEAR = /\b(hybrid|on[\s-]?site)\b/i;

type Listing = {
  id: unknown;
  url: unknown;
  title: unknown;
  company: unknown;
  location: unknown;
  html: string;
  salaryRange?: string;
  employmentType?: unknown;
  postedAt?: unknown;
  // Their listing page, when the apply link is a different address.
  sourceUrl?: unknown;
  expiresAt?: string;
  // Left out for a board where everything is listed as remote.
  remotePolicy?: RemotePolicy;
};

const text = (value: unknown, length = 200) => (typeof value === 'string' ? cleanLine(htmlToText(value), length) : '');

const candidate = (
  origin: Origin,
  board: string,
  host: string,
  listing: Listing,
  now: Date,
): Candidate | undefined => {
  const title = text(listing.title);
  const company = text(listing.company);
  const url = typeof listing.url === 'string' ? listing.url : '';
  const id = String(listing.id ?? '');
  const sourceUrl = typeof listing.sourceUrl === 'string' ? listing.sourceUrl : url;
  const theirs = (link: string) => hostOf(link)?.replace(/^www\./, '') === host;

  // Without their own link there is nothing to attribute it to.
  if (!title || !company || !id || !theirs(url) || !theirs(sourceUrl) || !isRole(title)) return undefined;
  // Expired listings are not shown.
  if (listing.expiresAt && Date.parse(listing.expiresAt) <= now.getTime()) return undefined;

  const location = text(listing.location, 120) || undefined;
  const externalKey = `${origin.toLowerCase().replace('_', '')}:${id}`;

  return {
    key: externalKey,
    origin,
    provenance: {
      sourceUrl,
      retrievedAt: now.toISOString(),
      evidence: cleanLine(`Source: ${board}. It lists "${title}" at ${company}${location ? ` (${location})` : ''}.`, 300),
    },
    company: { name: company },
    job: {
      title,
      url,
      ...(location ? { location } : {}),
      // On a remote-only board, one that also says hybrid or onsite is unclear.
      remotePolicy: listing.remotePolicy ?? (UNCLEAR.test(`${title} ${location ?? ''}`) ? 'UNKNOWN' : 'REMOTE'),
      employmentType: employment(listing.employmentType),
      ...(listing.salaryRange ? { salaryRange: listing.salaryRange } : {}),
      description: description(listing.html),
      atsProvider: board,
      externalKey,
      postedAt: toIsoDate(listing.postedAt),
      ...(listing.expiresAt ? { expiresAt: listing.expiresAt } : {}),
    },
  };
};

const found = (listings: (Candidate | undefined)[]) => ({
  candidates: listings.filter((entry): entry is Candidate => Boolean(entry)),
  listed: listings.length,
});

export const parseRemoteOk = (body: string, now: Date) => {
  const answer = parseJson(body, 'Remote OK');

  if (!Array.isArray(answer)) throw unexpected('Remote OK');

  // The first entry is their terms, not a job.
  return found(
    answer
      .filter((job) => job && !job.legal)
      .map((job) => {
        const pay = formatPay(undefined, job.salary_min, job.salary_max);

        return candidate(
          'REMOTE_OK',
          'Remote OK',
          'remoteok.com',
          {
            id: job.id,
            url: job.url,
            title: job.position,
            company: job.company,
            location: job.location,
            html: String(job.description ?? '').replace(SPAM_TRAP, ''),
            salaryRange: pay && `${pay} (as listed on Remote OK, currency not stated)`,
            postedAt: job.date,
          },
          now,
        );
      }),
  );
};

export const parseRemotive = (body: string, now: Date) => {
  const jobs = parseJson(body, 'Remotive')?.jobs;

  if (!Array.isArray(jobs)) throw unexpected('Remotive');

  return found(
    jobs.map((job) =>
      candidate(
        'REMOTIVE',
        'Remotive',
        'remotive.com',
        {
          id: job?.id,
          url: job?.url,
          title: job?.title,
          company: job?.company_name,
          location: job?.candidate_required_location,
          html: String(job?.description ?? ''),
          salaryRange: text(job?.salary, 100) || undefined,
          employmentType: job?.job_type,
          postedAt: job?.publication_date,
        },
        now,
      ),
    ),
  );
};

const statedPay = (board: string, currency: unknown, min: unknown, max: unknown, period: unknown) => {
  const code = text(currency, 10);
  const pay = formatPay(code || undefined, min, max, text(period, 20) || undefined);

  return pay && `${pay} (as listed on ${board}${code ? '' : ', currency not stated'})`;
};

// These APIs give times in seconds.
const fromSeconds = (value: unknown) => (typeof value === 'number' && value > 0 ? toIsoDate(value * 1000) : undefined);

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

export const parseHimalayas = (body: string, now: Date) => {
  const jobs = parseJson(body, 'Himalayas')?.jobs;

  if (!Array.isArray(jobs)) throw unexpected('Himalayas');

  return found(
    jobs.map((job) => {
      const countries = strings(job?.locationRestrictions).join(', ');
      const zones = strings(job?.timezoneRestrictions).join(', ');
      // The location field is short, so the full lists also open the description.
      const eligibility = [
        countries && `Countries listed by Himalayas: ${countries}.`,
        zones && `Time zones (UTC offsets) listed by Himalayas: ${zones}.`,
      ]
        .filter(Boolean)
        .map((line) => `<p>${line}</p>`)
        .join('');

      return candidate(
        'HIMALAYAS',
        'Himalayas',
        'himalayas.app',
        {
          id: job?.guid,
          // Their terms: applying goes through applicationLink, unchanged.
          url: job?.applicationLink,
          sourceUrl: job?.guid,
          title: job?.title,
          company: job?.companyName,
          location: countries,
          html: `${eligibility}${String(job?.description ?? '')}`,
          salaryRange: statedPay('Himalayas', job?.currency, job?.minSalary, job?.maxSalary, job?.salaryPeriod),
          employmentType: job?.employmentType,
          // pubDate is when it was last updated, not posted, so no posting date is stored.
          expiresAt: fromSeconds(job?.expiryDate),
        },
        now,
      );
    }),
  );
};

export const parseJobicy = (body: string, now: Date) => {
  const jobs = parseJson(body, 'Jobicy')?.jobs;

  if (!Array.isArray(jobs)) throw unexpected('Jobicy');

  return found(
    jobs.map((job) =>
      candidate(
        'JOBICY',
        'Jobicy',
        'jobicy.com',
        {
          id: job?.id,
          url: job?.url,
          title: job?.jobTitle,
          company: job?.companyName,
          location: job?.jobGeo,
          html: String(job?.jobDescription ?? ''),
          salaryRange: statedPay('Jobicy', job?.salaryCurrency, job?.salaryMin, job?.salaryMax, job?.salaryPeriod),
          employmentType: job?.jobType,
          postedAt: job?.pubDate,
          expiresAt: toIsoDate(job?.expiryDate ?? undefined),
        },
        now,
      ),
    ),
  );
};

// "remote: false" does not say onsite, so only what the title or place states is used then.
const arbeitnowRemote = (remote: unknown, stated: string): RemotePolicy => {
  if (remote === true) return UNCLEAR.test(stated) ? 'UNKNOWN' : 'REMOTE';

  const policy = statedRemotePolicy(stated);

  return policy === 'REMOTE' ? 'UNKNOWN' : policy;
};

export const parseArbeitnow = (body: string, now: Date) => {
  const jobs = parseJson(body, 'Arbeitnow')?.data;

  if (!Array.isArray(jobs)) throw unexpected('Arbeitnow');

  return found(
    jobs.map((job) =>
      candidate(
        'ARBEITNOW',
        'Arbeitnow',
        'arbeitnow.com',
        {
          id: job?.slug,
          url: job?.url,
          title: job?.title,
          company: job?.company_name,
          location: job?.location,
          html: String(job?.description ?? ''),
          employmentType: job?.job_types,
          postedAt: fromSeconds(job?.created_at),
          remotePolicy: arbeitnowRemote(job?.remote, `${job?.title ?? ''} ${job?.location ?? ''}`),
        },
        now,
      ),
    ),
  );
};

export const parseWorkingNomads = (body: string, now: Date) => {
  const jobs = parseJson(body, 'Working Nomads');

  if (!Array.isArray(jobs)) throw unexpected('Working Nomads');

  return found(
    jobs.map((job) =>
      candidate(
        'WORKING_NOMADS',
        'Working Nomads',
        'workingnomads.com',
        {
          // Their answer has no id field; the number in their link is one.
          id: /\/job\/go\/(\d+)/.exec(String(job?.url))?.[1],
          url: job?.url,
          title: job?.title,
          company: job?.company_name,
          location: job?.location,
          html: String(job?.description ?? ''),
          postedAt: job?.pub_date,
        },
        now,
      ),
    ),
  );
};

export const parseWeWorkRemotely = (body: string, now: Date) => {
  if (body.length > MAX_PAGE_CHARACTERS || !/<rss\b/i.test(body)) throw unexpected('We Work Remotely');

  return found(
    [...xmlElements(body, 'item')].slice(0, 200).map((item) => {
      // Titles read "Company: Role".
      const [company, ...role] = cleanLine(htmlToText(tag(item, 'title'))).split(': ');
      const link = tag(item, 'guid').trim();

      return candidate(
        'WE_WORK_REMOTELY',
        'We Work Remotely',
        'weworkremotely.com',
        {
          id: /\/remote-jobs\/([^/?#]+)/.exec(link)?.[1],
          url: link,
          title: role.join(': '),
          company,
          location: tag(item, 'region'),
          html: tag(item, 'description'),
          employmentType: tag(item, 'type').trim(),
          postedAt: tag(item, 'pubDate').trim(),
        },
        now,
      );
    }),
  );
};

// Documented APIs, so robots.txt (written for crawlers) is not consulted, as for the other APIs.
const OPTIONS = { obeyRobots: false, accept: 'application/json' };

export const fetchRemoteOk = async (fetcher: Fetcher, now: Date) =>
  parseRemoteOk((await fetcher.get(REMOTE_OK_URL, OPTIONS)).body, now);

export const fetchRemotive = async (fetcher: Fetcher, now: Date) =>
  parseRemotive((await fetcher.get(REMOTIVE_URL, OPTIONS)).body, now);

export const fetchHimalayas = async (fetcher: Fetcher, now: Date) =>
  parseHimalayas((await fetcher.get(HIMALAYAS_URL, OPTIONS)).body, now);

export const fetchJobicy = async (fetcher: Fetcher, now: Date) =>
  parseJobicy((await fetcher.get(JOBICY_URL, OPTIONS)).body, now);

export const fetchArbeitnow = async (fetcher: Fetcher, now: Date) =>
  parseArbeitnow((await fetcher.get(ARBEITNOW_URL, OPTIONS)).body, now);

export const fetchWorkingNomads = async (fetcher: Fetcher, now: Date) =>
  parseWorkingNomads((await fetcher.get(WORKING_NOMADS_URL, OPTIONS)).body, now);

export const fetchWeWorkRemotely = async (fetcher: Fetcher, now: Date) => {
  const { body } = await fetcher.get(WE_WORK_REMOTELY_URL, { obeyRobots: true, accept: 'application/rss+xml, application/xml' });

  return parseWeWorkRemotely(body, now);
};

export const REMOTE_BOARDS = {
  REMOTE_OK: { url: REMOTE_OK_URL, read: fetchRemoteOk },
  REMOTIVE: { url: REMOTIVE_URL, read: fetchRemotive },
  HIMALAYAS: { url: HIMALAYAS_URL, read: fetchHimalayas },
  JOBICY: { url: JOBICY_URL, read: fetchJobicy },
  ARBEITNOW: { url: ARBEITNOW_URL, read: fetchArbeitnow },
  WORKING_NOMADS: { url: WORKING_NOMADS_URL, read: fetchWorkingNomads },
  WE_WORK_REMOTELY: { url: WE_WORK_REMOTELY_URL, read: fetchWeWorkRemotely },
};

export const isRemoteBoard = (kind: string): kind is keyof typeof REMOTE_BOARDS => Object.hasOwn(REMOTE_BOARDS, kind);
