import { type BoardKind } from 'src/discovery/types';

// Their terms forbid automated fetching. A link to one of these is stored, never opened.
export const NEVER_FETCHED_DOMAINS = [
  'linkedin.com',
  'linkedin.cn',
  'lnkd.in',
  'licdn.com',
  'crunchbase.com',
  'ycombinator.com',
  'workatastartup.com',
];

const underDomain = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

export const parseWebUrl = (value: string | null | undefined): URL | undefined => {
  const text = (value ?? '').trim();

  if (text === '' || /\s/.test(text)) return undefined;

  // "acme.com/jobs" is a web address; "mailto:x" and "javascript:x" are not.
  const hasScheme = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text);

  try {
    const url = new URL(hasScheme ? text : `https://${text}`);

    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    if (url.username || url.password) return undefined;

    return url.hostname.includes('.') || url.hostname.startsWith('[') ? url : undefined;
  } catch {
    return undefined;
  }
};

export const webLink = (value: string | null | undefined): string | undefined => parseWebUrl(value)?.href;

export const hostOf = (value: string | null | undefined): string | undefined =>
  parseWebUrl(value)?.hostname.toLowerCase().replace(/\.+$/, '');

export const isNeverFetched = (value: string): boolean => {
  const host = hostOf(value);

  return host !== undefined && NEVER_FETCHED_DOMAINS.some((domain) => underDomain(host, domain));
};

export type LinkedInKind = 'profile' | 'company' | 'other';

export const linkedInKind = (value: string | null | undefined): LinkedInKind | undefined => {
  const url = parseWebUrl(value);

  if (!url || !underDomain(url.hostname, 'linkedin.com')) return undefined;
  if (/^\/(in|pub)\/[^/]+/i.test(url.pathname)) return 'profile';

  return /^\/company\/[^/]+/i.test(url.pathname) ? 'company' : 'other';
};

const BOARD_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;

export const boardPageUrl = (kind: BoardKind, handle: string) =>
  ({
    GREENHOUSE: `https://boards.greenhouse.io/${handle}`,
    LEVER: `https://jobs.lever.co/${handle}`,
    ASHBY: `https://jobs.ashbyhq.com/${handle}`,
  })[kind];

export const boardFromLink = (value: string | null | undefined): { kind: BoardKind; handle: string } | undefined => {
  const url = parseWebUrl(value);

  if (!url) return undefined;

  const [first = '', second = ''] = url.pathname.split('/').filter(Boolean);
  const host = url.hostname;
  let found: { kind: BoardKind; handle: string } | undefined;

  if (host === 'boards.greenhouse.io' || host === 'job-boards.greenhouse.io') {
    found = { kind: 'GREENHOUSE', handle: first === 'embed' ? (url.searchParams.get('for') ?? '') : first };
  } else if (host === 'boards-api.greenhouse.io') {
    found = { kind: 'GREENHOUSE', handle: second === 'boards' ? (url.pathname.split('/')[3] ?? '') : '' };
  } else if (host === 'jobs.lever.co') {
    found = { kind: 'LEVER', handle: first };
  } else if (host === 'jobs.ashbyhq.com') {
    found = { kind: 'ASHBY', handle: first };
  }

  return found && isBoardName(found.handle) ? found : undefined;
};

export const isBoardName = (value: string) => BOARD_NAME.test(value) && !value.includes('..');

// Hosts shared by many companies cannot identify one.
const SHARED_HOSTS = [
  ...NEVER_FETCHED_DOMAINS,
  'greenhouse.io',
  'lever.co',
  'ashbyhq.com',
  'github.com',
  'github.io',
  'twitter.com',
  'x.com',
  'facebook.com',
  'instagram.com',
  'google.com',
  'notion.site',
  'medium.com',
  'wellfound.com',
  'entrackr.com',
  'inc42.com',
  'techcrunch.com',
];

export const companyDomain = (value: string | null | undefined): string | undefined => {
  const host = hostOf(value)?.replace(/^www\./, '');

  return host && !SHARED_HOSTS.some((domain) => underDomain(host, domain)) ? host : undefined;
};

// Two links with the same key point at the same thing.
export const linkKey = (value: string | null | undefined): string | undefined => {
  const url = parseWebUrl(value);

  if (!url) return undefined;

  const host = url.hostname.toLowerCase().replace(/^www\./, '');

  if (underDomain(host, 'linkedin.com')) {
    // Country subdomains, tracking parameters and letter case do not change the profile.
    return `linkedin.com${url.pathname.replace(/\/+$/, '').toLowerCase()}`;
  }

  const query = [...url.searchParams]
    .filter(([name]) => !/^(utm_|ref$|source$|gh_src$|lever-source|lever-origin)/i.test(name))
    .map(([name, entry]) => `${name}=${entry}`)
    .sort()
    .join('&');

  return `${host}${url.pathname.replace(/\/+$/, '')}${query ? `?${query}` : ''}`;
};
