// Hacker News "Who is hiring", through the public HN Search (Algolia) API. The post links on
// news.ycombinator.com are stored as the source and never opened.
// Written from the documented format; never run against the live API.
//
// A post is free text, usually headed "Company | Role | Place | ...". Titles, company names and
// addresses are only ever copied from it. What is not clearly stated is left out.
import { isEmailSyntax, normalizeEmail } from 'src/contacts/address';
import { type Fetcher, SourceError } from 'src/discovery/http/fetcher';
import { parseJson, statedRemotePolicy, unexpected } from 'src/discovery/sources/job-board';
import { cleanBlock, cleanLine, htmlToText, toIsoDate, truncate } from 'src/discovery/text';
import { type Candidate, type EmploymentType } from 'src/discovery/types';
import { companyDomain } from 'src/discovery/urls';

const API = 'https://hn.algolia.com/api/v1';

export const HACKER_NEWS_THREADS_URL = `${API}/search_by_date?tags=story,author_whoishiring&hitsPerPage=10`;
export const hackerNewsThreadUrl = (id: string) => `${API}/items/${id}`;

const MAX_ROLES_PER_POST = 5;
const MAX_ADDRESSES_PER_POST = 3;

const SKIP_INBOXES = new Set([
  'noreply',
  'no-reply',
  'donotreply',
  'privacy',
  'legal',
  'abuse',
  'security',
  'dpo',
  'support',
  'billing',
  'sales',
  'press',
  'media',
  'info',
  'help',
  'unsubscribe',
  'webmaster',
  'accommodations',
  'accessibility',
]);

// "firstname.lastname@acme.com" describes a pattern, not a mailbox.
const PLACEHOLDER = /^(?:(?:first|last|your|my)?[._-]?name|first|last|you|firstname|lastname|f|l)(?:[._-](?:first|last|name|firstname|lastname|l))*$/;

// The look-behind stops the tail of "{first}.jobs@" or "me+[you]@" being read as an address.
const EMAIL = /(?<![\w.%+\-{}[\]<>])[A-Za-z0-9][A-Za-z0-9._%+-]*@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}(?![\w@{[<-])/g;
const URLS = /\bhttps?:\/\/[^\s<>()|]+/gi;

const ROLE_NOUN = /\b(engineers?|developers?|programmers?|swes?|sres?|architects?|member of (?:the )?technical staff)\b/i;
const ENGINEERING_LEAD = /\b(?:(?:head|director|vp) of engineering|engineering (?:manager|lead|director))\b/i;
const NOT_ENGINEERING =
  /\b(sales|solutions?|support|customer|mechanical|electrical|hardware|civil|chemical|manufacturing) (engineer|developer|architect)|\b(business|sales) developer\b|\bdeveloper (advocate|relations|marketing|evangelist)\b/i;
// "Developer tools" describes what a company makes, not who it hires.
const PRODUCT_WORDS = /\bdeveloper[\s-](tools?|platforms?|productivity|experience|infrastructure|first)\b/gi;
const LEAD_IN =
  /^(?:(?:we(?:'|’)?re|we are)\s+)?(?:(?:now|actively)\s+)?(?:(?:hiring|looking for|seeking|roles?|positions?|open roles?|multiple roles)\b(?:\s+for)?\s*:?\s*)?(?:(?:a|an)\s+)?/i;
const SENTENCE = /\b(we|our|us|you|your|join|help|build|building|are|is|who|hire|hiring)\b|[!?]|\.\s/i;
// A bracket after a title that is about place, pay or terms, not part of the title.
const ASIDE = /\s*\((?=[^()]*(?:remote|on[\s-]?site|hybrid|[$€£₹]|\d|full[\s-]?time|part[\s-]?time|contract|visa|usa?\b|eu\b))[^()]*\)\s*$/i;

export const isRole = (text: string) => {
  const stated = text.replace(PRODUCT_WORDS, ' ');

  return (ROLE_NOUN.test(stated) || ENGINEERING_LEAD.test(stated)) && !NOT_ENGINEERING.test(stated);
};

const tidyTitle = (piece: string) =>
  piece
    .replace(URLS, ' ')
    .replace(EMAIL, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(LEAD_IN, '')
    .replace(ASIDE, '')
    .replace(/^[\s,:;*–—-]+|[\s,:;.*–—-]+$/g, '');

// The engineering titles written in one part of the header, as written.
const titlesIn = (segment: string): string[] =>
  segment
    .split(/\s*;\s*|\s+\/\s+|\s+•\s+/)
    .flatMap((part) => {
      const listed = part.split(/\s*,\s*(?:and\s+|&\s+)?/);

      // A comma separates titles only when two of the pieces are titles themselves:
      // "Senior Engineer, Payments" is one title.
      return listed.filter((piece) => ROLE_NOUN.test(piece)).length > 1 ? listed : [part];
    })
    .map(tidyTitle)
    .filter((title) => title.length <= 90 && title.split(' ').length <= 10 && !SENTENCE.test(title) && isRole(title));

const companyIn = (segment: string): string | undefined => {
  const name = segment
    .replace(URLS, ' ')
    .replace(/\([^()]*\)?|\[[^\]]*\]?/g, ' ')
    .split(/\s+[–—-]\s+|:\s/)[0]
    .replace(/\s+/g, ' ')
    .replace(/[\s,;–—-]+$/g, '')
    .trim();

  if (!name || name.length > 60 || name.split(' ').length > 6) return undefined;

  return SENTENCE.test(name) || ROLE_NOUN.test(name.replace(PRODUCT_WORDS, ' ')) ? undefined : name;
};

const squashed = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

// A post links to many things. Only a domain that carries the company's name is taken as its site,
// because a wrong one would merge two companies.
const websiteFor = (company: string, links: string[]): string | undefined => {
  const words = company.toLowerCase().split(/\s+/).map(squashed);
  const names = [squashed(company), words[0]].filter((name) => name.length >= 3);

  for (const link of links) {
    const domain = companyDomain(link);

    if (!domain) continue;

    const labels = domain.split('.');
    // "jobs.acme.com" is acme.com's page.
    const own = labels.length > 2 && /^(jobs|careers|apply|www)$/.test(labels[0]) ? labels.slice(1) : labels;

    if (names.includes(squashed(own[0])) || names.includes(squashed(own.join('')))) return `https://${own.join('.')}`;
  }

  return undefined;
};

// Only addresses written plainly in the visible text. One spelled out to avoid robots stays in the post.
const addressesIn = (text: string): string[] =>
  [...new Set((text.replace(URLS, ' ').match(EMAIL) ?? []).map(normalizeEmail))]
    .filter((address) => {
      const local = address.split('@')[0].split('+')[0];

      return isEmailSyntax(address) && !SKIP_INBOXES.has(local) && !PLACEHOLDER.test(local);
    })
    .slice(0, MAX_ADDRESSES_PER_POST);

const EMPLOYMENT: [RegExp, EmploymentType][] = [
  [/^full[\s-]?time$/i, 'FULL_TIME'],
  [/^part[\s-]?time$/i, 'PART_TIME'],
  [/^contract$/i, 'CONTRACT'],
  [/^intern(ship)?s?$/i, 'INTERNSHIP'],
];

// One comment. "skipped" is a post about hiring that Knitting could not take anything from.
const postCandidates = (comment: any, month: string, now: Date): Candidate[] | 'skipped' | undefined => {
  if (typeof comment?.text !== 'string' || !Number.isInteger(comment.id)) return undefined;

  const html = comment.text.replace(/<p>/gi, '\n');
  const text = cleanBlock(htmlToText(html));
  const header = cleanLine(htmlToText(html.split('\n')[0]), 300);
  const segments = header.split('|').map((segment) => segment.trim());

  // A top-level comment without that heading is not read as a posting.
  if (segments.length < 2) return 'skipped';

  const company = companyIn(segments[0]);

  if (!company) return 'skipped';

  const rest = segments.slice(1).filter(Boolean);
  const titles = [...new Map(rest.flatMap(titlesIn).map((title) => [title.toLowerCase(), title])).values()].slice(
    0,
    MAX_ROLES_PER_POST,
  );
  const addresses = addressesIn(text);

  // With no stated title, an address is still kept when the post is about engineering.
  if (titles.length === 0 && (addresses.length === 0 || !isRole(text))) return 'skipped';

  const places = rest.filter((segment) => /\b(remote|on[\s-]?site|hybrid)\b/i.test(segment) && titlesIn(segment).length === 0);
  const location = cleanLine(places.join(', ').replace(URLS, ' '), 120) || undefined;
  const employmentType = EMPLOYMENT.find(([pattern]) => rest.some((segment) => pattern.test(segment)))?.[1] ?? 'UNKNOWN';
  const links = [...comment.text.matchAll(/href="([^"]+)"/g)].map(([, href]) => htmlToText(href));
  const website = websiteFor(company, [...links, ...(header.match(URLS) ?? [])]);
  const url = `https://news.ycombinator.com/item?id=${comment.id}`;
  const post = `Hacker News "Who is hiring"${month} post`;

  const candidate = (key: string, address?: string): Candidate => ({
    key,
    origin: 'HACKER_NEWS',
    provenance: {
      sourceUrl: url,
      retrievedAt: now.toISOString(),
      evidence: cleanLine(`${post}${address ? ` writes ${address}` : ''}: "${truncate(header, 200)}"`, 300),
    },
    company: { name: company, ...(website ? { website } : {}) },
    ...(address
      ? {
          // The post names no person, so the record says what the address is instead of guessing one.
          person: {
            firstName: company,
            lastName: 'hiring contact',
            relevance: 'Address written in a Hacker News "Who is hiring" post. The post does not say whose it is.',
          },
          email: { address, source: 'PUBLIC_PAGE' as const },
        }
      : {}),
  });

  const jobs = titles.map((title, at): Candidate => {
    const externalKey = `hackernews:${comment.id}:${squashed(title) || at}`;
    const base = candidate(externalKey, at === 0 ? addresses[0] : undefined);

    return {
      ...base,
      job: {
        title,
        url,
        ...(location ? { location } : {}),
        remotePolicy: statedRemotePolicy(location ?? ''),
        employmentType,
        description: text,
        externalKey,
        postedAt: toIsoDate(comment.created_at),
      },
    };
  });
  const contacts = addresses
    .slice(jobs.length > 0 ? 1 : 0)
    .map((address) => candidate(`hackernews:${comment.id}:${address}`, address));

  return [...jobs, ...contacts];
};

export const parseHackerNewsThread = (body: string, now: Date) => {
  const thread = parseJson(body, 'Hacker News');

  if (!Array.isArray(thread?.children)) throw unexpected('Hacker News');

  const month = /\(([A-Za-z]+ \d{4})\)/.exec(String(thread.title ?? ''))?.[1];
  const candidates: Candidate[] = [];
  let posts = 0;
  let skipped = 0;

  // Top-level comments only: replies are conversation, not postings.
  for (const comment of thread.children) {
    const found = postCandidates(comment, month ? ` (${month})` : '', now);

    if (!found) continue;

    posts += 1;
    if (found === 'skipped') skipped += 1;
    else candidates.push(...found);
  }

  return { candidates, posts, skipped, month };
};

const latestThreadId = (body: string): string => {
  const hits = parseJson(body, 'Hacker News')?.hits;

  if (!Array.isArray(hits)) throw unexpected('Hacker News');

  const id = hits.find((hit: any) => /who is hiring/i.test(String(hit?.title)))?.objectID;

  if (!/^\d+$/.test(String(id))) {
    throw new SourceError('not found', 'No "Who is hiring" thread was in the latest results.');
  }

  return String(id);
};

export const fetchHackerNews = async (fetcher: Fetcher, now: Date) => {
  const options = { obeyRobots: false, accept: 'application/json' };
  const found = await fetcher.get(HACKER_NEWS_THREADS_URL, options);
  const thread = await fetcher.get(hackerNewsThreadUrl(latestThreadId(found.body)), options);

  return parseHackerNewsThread(thread.body, now);
};
