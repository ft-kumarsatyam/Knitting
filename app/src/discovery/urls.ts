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
  'wellfound.com',
  'dealroom.co',
  'f6s.com',
  'indeed.com',
  'glassdoor.com',
  'naukri.com',
  'instahyre.com',
];

// Archives, caches, translators and reader proxies hand out copies of other sites' pages:
// reading a never-fetched site through one is still reading it.
const COPY_SERVICES = [
  'archive.org',
  'archive.today',
  'archive.ph',
  'archive.is',
  'archive.li',
  'archive.vn',
  'archive.fo',
  'archive.md',
  'ghostarchive.org',
  'webcitation.org',
  'mementoweb.org',
  'arquivo.pt',
  'webcache.googleusercontent.com',
  'cc.bingj.com',
  'ampproject.org',
  'translate.goog',
  'translate.googleusercontent.com',
  'translate.yandex.com',
  'translate.yandex.ru',
  'translated.turbopages.org',
  'microsofttranslator.com',
  'translatetheweb.com',
  'r.jina.ai',
  's.jina.ai',
  '12ft.io',
  '1ft.io',
  'removepaywall.com',
  'textise.net',
  'txtify.it',
  'allorigins.win',
  'corsproxy.io',
];
// translate.google.com and its country forms.
const GOOGLE_TRANSLATE = /^translate\.google(\.[a-z]{2,3}){1,2}$/;

const NAMES_NEVER_FETCHED = new RegExp(
  `(^|[^a-z0-9-])(${NEVER_FETCHED_DOMAINS.map((domain) => domain.replaceAll('.', '\\.')).join('|')})(?![a-z0-9-])`,
);

// Longer than any real page link, and short enough that no check on it is slow.
const MAX_URL_LENGTH = 4096;

const underDomain = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

// A link inside a link is often percent-encoded, sometimes more than once.
const decoded = (value: string) => {
  let text = value;

  for (let pass = 0; pass < 5; pass++) {
    const next = text.replace(/%([0-9a-f]{2})/gi, (_match, hex: string) => String.fromCharCode(parseInt(hex, 16)));

    if (next === text) break;
    text = next;
  }

  return text.toLowerCase();
};

export const parseWebUrl = (value: string | null | undefined): URL | undefined => {
  const text = (value ?? '').trim();

  if (text === '' || text.length > MAX_URL_LENGTH || /\s/.test(text)) return undefined;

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

// Why a link must not be opened, or nothing. Checked for the first address and every redirect.
export const neverFetchedBecause = (value: string): string | undefined => {
  const url = parseWebUrl(value);
  const host = hostOf(value);

  if (!url || host === undefined) return undefined;

  if (NEVER_FETCHED_DOMAINS.some((domain) => underDomain(host, domain))) {
    return `${host} does not allow automatic fetching.`;
  }

  if (COPY_SERVICES.some((domain) => underDomain(host, domain)) || GOOGLE_TRANSLATE.test(host)) {
    return `${host} passes on copies of other sites, so Knitting does not read it. Use the original page.`;
  }

  return NAMES_NEVER_FETCHED.test(decoded(`${url.pathname}${url.search}`))
    ? 'This link points on to a site that does not allow automatic fetching.'
    : undefined;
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
    RECRUITEE: `https://${handle}.recruitee.com`,
    WORKABLE: `https://apply.workable.com/${handle}`,
    SMARTRECRUITERS: `https://jobs.smartrecruiters.com/${handle}`,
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
  } else if (host.endsWith('.recruitee.com') && host !== 'www.recruitee.com') {
    found = { kind: 'RECRUITEE', handle: host.slice(0, -'.recruitee.com'.length) };
  } else if (host === 'apply.workable.com' && first !== 'j' && first !== 'api') {
    found = { kind: 'WORKABLE', handle: first };
  } else if (host === 'jobs.smartrecruiters.com' || host === 'careers.smartrecruiters.com') {
    found = { kind: 'SMARTRECRUITERS', handle: first };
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
  'recruitee.com',
  'workable.com',
  'smartrecruiters.com',
  'github.com',
  'github.io',
  'twitter.com',
  'x.com',
  'facebook.com',
  'instagram.com',
  'google.com',
  'notion.site',
  'medium.com',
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
