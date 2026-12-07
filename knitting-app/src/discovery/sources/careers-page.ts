// A public careers page, read with a plain request. Jobs are taken only from the page's own
// structured data (schema.org JobPosting), and linked job boards are suggested as sources.
// Headings and link texts are never turned into vacancies by guesswork.
import { type Fetcher, SourceError } from 'src/discovery/http/fetcher';
import { type BoardContext, description, formatPay } from 'src/discovery/sources/job-board';
import { cleanLine, decodeEntities, hiddenBlocks, MAX_PAGE_CHARACTERS, toIsoDate } from 'src/discovery/text';
import { type Candidate, type EmploymentType, type SourceOutcome } from 'src/discovery/types';
import { boardFromLink, webLink } from 'src/discovery/urls';

const EMPLOYMENT: Record<string, EmploymentType> = {
  FULL_TIME: 'FULL_TIME',
  PART_TIME: 'PART_TIME',
  CONTRACTOR: 'CONTRACT',
  INTERN: 'INTERNSHIP',
};

const MAX_POSTINGS = 200;
const MAX_LINKS = 500;

const asList = (value: unknown): any[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);

const findPostings = (value: unknown, found: any[], depth = 0) => {
  if (!value || typeof value !== 'object' || depth > 6 || found.length >= MAX_POSTINGS) return;

  if (!Array.isArray(value) && asList((value as any)['@type']).includes('JobPosting')) {
    found.push(value);
    return;
  }

  Object.values(value).forEach((entry) => findPostings(entry, found, depth + 1));
};

const structuredPostings = (html: string): any[] => {
  const found: any[] = [];

  for (const { name, attributes, content } of hiddenBlocks(html)) {
    if (name !== 'script' || !/(?:^|\s)type\s*=\s*["']application\/ld\+json["']/i.test(attributes)) continue;

    try {
      findPostings(JSON.parse(content), found);
    } catch {
      // A broken block is skipped; the others may still be readable.
    }
  }

  return found;
};

export const linkedBoards = (html: string): NonNullable<SourceOutcome['suggestions']> => {
  const links = html.match(/https?:\/\/(?:boards|job-boards)\.greenhouse\.io\/[^\s"'<>\\)]+|https?:\/\/jobs\.(?:lever\.co|ashbyhq\.com)\/[^\s"'<>\\)]+/g) ?? [];
  const boards = links.slice(0, MAX_LINKS).flatMap((link) => boardFromLink(decodeEntities(link)) ?? []);

  return [...new Map(boards.map((board) => [`${board.kind}:${board.handle}`, board])).values()].slice(0, 5);
};

const locationOf = (posting: any) =>
  cleanLine(
    asList(posting.jobLocation)
      .map(({ address } = {}) => {
        if (typeof address === 'string') return address;

        const country = address?.addressCountry;

        return [address?.addressLocality, address?.addressRegion, typeof country === 'object' ? country?.name : country]
          .filter((part) => typeof part === 'string' && part)
          .join(', ');
      })
      .filter(Boolean)
      .join('; '),
  ) || undefined;

const salaryOf = (posting: any) => {
  const salary = posting.baseSalary;
  const value = salary?.value;
  const unit = typeof value?.unitText === 'string' ? `per ${value.unitText.toLowerCase()}` : undefined;

  return formatPay(salary?.currency, value?.minValue ?? value?.value, value?.maxValue ?? value?.value, unit);
};

export const parseCareersPage = (
  html: string,
  pageUrl: string,
  context: Omit<BoardContext, 'handle'>,
): Candidate[] => {
  const { companyName, companyId, now } = context;
  const { host } = new URL(pageUrl);

  if (html.length > MAX_PAGE_CHARACTERS) {
    throw new SourceError('too large', 'This page is too large to read. Add jobs by hand.');
  }

  return structuredPostings(html).flatMap((posting): Candidate[] => {
    const title = cleanLine(decodeEntities(String(posting.title ?? '')));
    const expires = toIsoDate(posting.validThrough);

    if (!title || (expires && Date.parse(expires) < now.getTime())) return [];

    const url = typeof posting.url === 'string' ? webLink(URL.canParse(posting.url, pageUrl) ? new URL(posting.url, pageUrl).href : undefined) : undefined;
    const location = locationOf(posting);
    const identifier = cleanLine(String(posting.identifier?.value ?? (typeof posting.identifier === 'string' ? posting.identifier : '')), 100);
    const externalKey = `careers:${host}:${identifier || url || `${title}|${location ?? ''}`}`.slice(0, 500);
    const types = asList(posting.employmentType);

    return [
      {
        key: externalKey,
        origin: 'CAREERS_PAGE',
        provenance: {
          sourceUrl: pageUrl,
          retrievedAt: now.toISOString(),
          evidence: cleanLine(`Careers page on ${host} lists "${title}"${location ? ` in ${location}` : ''}.`, 300),
        },
        company: { id: companyId, name: companyName, careersUrl: pageUrl },
        job: {
          title,
          url,
          location,
          remotePolicy: posting.jobLocationType === 'TELECOMMUTE' ? 'REMOTE' : 'UNKNOWN',
          employmentType: (types.length === 1 && EMPLOYMENT[types[0]]) || 'UNKNOWN',
          salaryRange: salaryOf(posting),
          description: description(decodeEntities(String(posting.description ?? ''))),
          atsProvider: 'Careers page',
          externalKey,
          postedAt: toIsoDate(posting.datePosted),
        },
      },
    ];
  });
};

const boardNames = (boards: NonNullable<SourceOutcome['suggestions']>) =>
  boards.map(({ kind, handle }) => `${kind[0]}${kind.slice(1).toLowerCase()} "${handle}"`).join(', ');

export const fetchCareersPage = async (
  fetcher: Fetcher,
  pageUrl: string,
  context: Omit<BoardContext, 'handle'>,
) => {
  const own = boardFromLink(pageUrl);

  // A job board link is better read through the board's own feed.
  if (own) {
    return { candidates: [], suggestions: [own], message: `This is a job board. Add it as ${boardNames([own])}.` };
  }

  const page = await fetcher.get(pageUrl);
  const candidates = parseCareersPage(page.body, page.url, context);
  const redirected = boardFromLink(page.url);
  const suggestions = redirected ? [redirected] : linkedBoards(page.body);
  const boards = suggestions.length > 0 ? ` It links to ${boardNames(suggestions)}: add it as a source.` : '';

  if (candidates.length === 0 && suggestions.length === 0) {
    throw new SourceError(
      'unreadable',
      'No job list could be read from this page. It may need JavaScript, or have no openings. Add jobs by hand.',
    );
  }

  return {
    candidates,
    suggestions: suggestions.length > 0 ? suggestions : undefined,
    message: `${candidates.length} jobs read from the page.${boards}`,
  };
};
