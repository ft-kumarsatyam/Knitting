// Companies from the Y Combinator directory, read from yc-oss: a community copy, rebuilt daily and
// not run by Y Combinator. Companies only: no people and no contact details. No ycombinator.com
// page is opened; the directory link is stored as the source.
import { type Fetcher } from 'src/discovery/http/fetcher';
import { parseJson, unexpected } from 'src/discovery/sources/job-board';
import { cleanLine } from 'src/discovery/text';
import { type Candidate } from 'src/discovery/types';
import { hostOf, webLink } from 'src/discovery/urls';
import { describeYcFilters, type YcFilters } from 'src/discovery/yc-filters';

export const YC_LIST_URL = 'https://yc-oss.github.io/api/companies/all.json';
// The whole directory is one file, about 11 MB on 8 December 2026.
export const YC_MAX_BYTES = 30_000_000;

const REMOTE_REGIONS = ['Fully Remote', 'Partly Remote', 'Remote'];

const text = (value: unknown, length: number) => (typeof value === 'string' ? cleanLine(value, length) : '');

export const parseYcDirectory = (body: string, filters: YcFilters, now: Date) => {
  const companies = parseJson(body, 'yc-oss');

  if (!Array.isArray(companies)) throw unexpected('yc-oss');

  const retrievedOn = now.toISOString().slice(0, 10);
  const country = filters.country.toLowerCase();
  const found: { rank: number; candidate: Candidate }[] = [];

  for (const company of companies) {
    const name = text(company?.name, 200);
    const website = webLink(text(company?.website, 500));
    const size = company?.team_size;
    const id = String(company?.id ?? company?.slug ?? '');
    const regions: string[] = Array.isArray(company?.regions) ? company.regions.map(String) : [];
    const remote = REMOTE_REGIONS.find((region) => regions.includes(region));
    const hiring = company?.isHiring === true;

    if (company?.status !== 'Active' || !name || !website || !id) continue;
    // A company whose size is not stated does not match a size.
    if (typeof size !== 'number' || size < filters.minSize || size > filters.maxSize) continue;
    if (country && !regions.some((region) => region.toLowerCase() === country)) continue;
    if ((filters.remoteOnly && !remote) || (filters.hiringOnly && !hiring)) continue;

    const page = webLink(text(company.url, 500));
    const batch = text(company.batch, 40);
    const place = text(company.all_locations, 80);
    const facts = [
      batch && `YC ${batch}`,
      `${size} people`,
      place,
      remote ?? 'remote not stated',
      hiring ? 'marked as hiring' : 'not marked as hiring',
      text(company.one_liner, 150),
    ];

    found.push({
      // Hiring first, then remote.
      rank: (hiring ? 0 : 2) + (remote ? 0 : 1),
      candidate: {
        key: `yc:${id}`,
        origin: 'YC_DIRECTORY',
        provenance: {
          sourceUrl: page && hostOf(page)?.replace(/^www\./, '') === 'ycombinator.com' ? page : YC_LIST_URL,
          retrievedAt: now.toISOString(),
          evidence: cleanLine(
            `Unofficial copy (yc-oss) of the Y Combinator directory, retrieved ${retrievedOn}: ${facts.filter(Boolean).join(', ')}.`,
            300,
          ),
        },
        company: { name, website },
      },
    });
  }

  return {
    candidates: found.sort((a, b) => a.rank - b.rank).map(({ candidate }) => candidate),
    message: `${found.length} companies match (${describeYcFilters(filters)}) among ${companies.length} in the unofficial yc-oss copy, retrieved ${retrievedOn}.`,
  };
};

export const fetchYcDirectory = async (fetcher: Fetcher, filters: YcFilters, now: Date) =>
  parseYcDirectory(
    // A published data file, so robots.txt (written for crawlers) is not consulted, as for the APIs.
    (await fetcher.get(YC_LIST_URL, { obeyRobots: false, accept: 'application/json', maxBytes: YC_MAX_BYTES })).body,
    filters,
    now,
  );
