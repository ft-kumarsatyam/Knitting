// Hunter Domain Search: people at one company, with their work addresses. Each search spends the
// owner's Hunter allowance, so it only runs when they ask: never on a schedule.
// Written from Hunter's v2 documentation.
import { type Fetcher, SourceError } from 'src/discovery/http/fetcher';
import { parseJson, unexpected } from 'src/discovery/sources/job-board';
import { cleanLine } from 'src/discovery/text';
import { type Candidate } from 'src/discovery/types';
import { webLink } from 'src/discovery/urls';

const API = 'https://api.hunter.io/v2';
// The free plan returns no more than 10.
const RESULTS = 10;
const DEPARTMENTS = 'executive,it,management,hr';

export type PeopleContext = { domain: string; companyName?: string; companyId?: string; now: Date };

// Who to write to about an engineering job, best first.
const ROLES: [RegExp, string][] = [
  [/\b(recruit\w*|talent|people (ops|operations|partner)|head of people)\b/i, 'Recruiting contact'],
  [/\b(engineering|software|development)\b.*\b(manager|director|head|lead|vp)\b|\b(manager|director|head|lead|vp|vice president)\b.*\b(engineering|software|development)\b/i, 'Engineering leadership'],
  [/\b(cto|chief technology officer)\b/i, 'CTO'],
  [/\b(co-?founder|founder|ceo|chief executive)\b/i, 'Founder or CEO'],
  [/\b(engineer|developer|architect)\b/i, 'Engineer'],
];

export const roleOf = (title: string): { rank: number; why: string } => {
  const rank = ROLES.findIndex(([pattern]) => pattern.test(title));

  return rank < 0 ? { rank: ROLES.length, why: 'Other role' } : { rank, why: ROLES[rank][1] };
};

export const parseHunterPeople = (body: string, context: PeopleContext) => {
  const answer = parseJson(body, 'Hunter');
  const emails = answer?.data?.emails;

  if (!Array.isArray(emails)) throw unexpected('Hunter');

  const { domain, companyId, now } = context;
  const companyName = context.companyName || cleanLine(answer.data.organization) || domain;
  const found = emails.flatMap((entry: any) => {
    const address = cleanLine(entry?.value, 260).toLowerCase();
    const firstName = cleanLine(entry?.first_name, 100);
    const lastName = cleanLine(entry?.last_name, 100);
    const host = address.split('@')[1] ?? '';

    // A named person at this company's own domain, or nothing.
    if ((!firstName && !lastName) || (host !== domain && !host.endsWith(`.${domain}`))) return [];

    const title = cleanLine(entry.position);
    const role = roleOf(title);
    const seen = Array.isArray(entry.sources) ? entry.sources.find((source: any) => webLink(source?.uri)) : undefined;
    const confidence = typeof entry.confidence === 'number' ? ` Hunter's confidence: ${entry.confidence} of 100.` : '';
    const where = seen
      ? ` Seen on ${cleanLine(seen.domain, 80)}${seen.last_seen_on ? `, last on ${cleanLine(seen.last_seen_on, 10)}` : ''}.`
      : ' Hunter gave no public page for it.';
    const candidate: Candidate = {
      key: `hunter:${address}`,
      origin: 'HUNTER',
      provenance: {
        sourceUrl: webLink(seen?.uri) ?? 'https://hunter.io/',
        retrievedAt: now.toISOString(),
        evidence: cleanLine(`Hunter search of ${domain}: ${`${firstName} ${lastName}`.trim()}${title ? `, ${title}` : ''}.${confidence}${where}`, 300),
      },
      company: { id: companyId, name: companyName, website: `https://${domain}` },
      // Phone numbers in the answer are not kept.
      person: { firstName, lastName, title: title || undefined, profileUrl: webLink(entry.linkedin), relevance: role.why },
      email: { address, source: 'HUNTER' },
    };

    return [{ candidate, rank: role.rank }];
  });

  return {
    candidates: found.sort((a, b) => a.rank - b.rank).map(({ candidate }) => candidate),
    companyName,
    total: typeof answer.meta?.results === 'number' ? (answer.meta.results as number) : found.length,
  };
};

// The account answer costs nothing. It only adds a line, so any trouble with it is ignored.
const searchesLeft = async (fetcher: Fetcher, headers: Record<string, string>): Promise<string> => {
  try {
    const { body } = await fetcher.get(`${API}/account`, { obeyRobots: false, accept: 'application/json', headers });
    const requests = parseJson(body, 'Hunter')?.data?.requests;
    const left = requests?.credits?.remaining ?? requests?.searches?.remaining;

    return typeof left === 'number' ? ` ${Math.floor(left)} Hunter credits left.` : '';
  } catch {
    return '';
  }
};

const inPlainWords = (error: unknown): never => {
  if (!(error instanceof SourceError)) throw error;
  if (error.reason === 'needs a login') throw new SourceError('needs a login', 'Hunter refused the key. Check it in Knitting’s settings.');
  if (error.reason === 'rate limited') {
    throw new SourceError('rate limited', 'Hunter’s usage limit is reached. Nothing more is asked for now.', error.retryAfterAt);
  }

  throw error;
};

export const fetchHunterPeople = async (fetcher: Fetcher, apiKey: string | undefined, context: PeopleContext) => {
  const key = apiKey?.trim();

  if (!key) throw new SourceError('not set up', 'Add your Hunter API key first: Settings, then Applications, then Knitting.');

  // The key goes in a header so that it cannot end up in a saved or logged address.
  const headers = { 'X-API-KEY': key };
  const url = `${API}/domain-search?domain=${encodeURIComponent(context.domain)}&type=personal&department=${DEPARTMENTS}&limit=${RESULTS}`;
  const { body } = await fetcher.get(url, { obeyRobots: false, accept: 'application/json', headers }).catch(inPlainWords);
  const { candidates, companyName, total } = parseHunterPeople(body, context);
  const more = total > candidates.length ? ` Hunter has ${total} in these departments.` : '';

  return {
    candidates,
    companyName,
    message: `${candidates.length} ${candidates.length === 1 ? 'person' : 'people'} at ${context.domain}.${more}${await searchesLeft(fetcher, headers)}`,
  };
};
