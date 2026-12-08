// Every provider Knitting knows about. Pure: the screen and the server both read it.
// Verdicts and links come from docs/JOB_SOURCES_RESEARCH.md and the owner's intelligence spec.
// Nothing here is a legal opinion, and nothing claims an API or tool that was not seen in use.
import { SOURCE_CATALOG } from 'src/discovery/catalog';
import { type Provider, type SourceCategory, type SourceKind, type Verdict } from 'src/discovery/types';

type Connector = {
  category: SourceCategory;
  hosts: string[];
  website: string;
  docsUrl?: string;
  termsUrl?: string;
  verdict: Verdict;
  condition?: string;
};

// A Record over SourceKind, so a new connector without an entry does not compile.
const CONNECTORS: Record<SourceKind, Connector> = {
  GREENHOUSE: {
    category: 'ats',
    hosts: ['greenhouse.io'],
    website: 'https://www.greenhouse.com',
    docsUrl: 'https://docs.greenhouse.io/job-board.html',
    verdict: 'OK with conditions',
    condition: 'Go slowly. Requests may be rate limited.',
  },
  LEVER: {
    category: 'ats',
    hosts: ['lever.co'],
    website: 'https://www.lever.co',
    docsUrl: 'https://github.com/lever/postings-api',
    verdict: 'OK with conditions',
    condition: 'Published jobs only, slowly.',
  },
  ASHBY: {
    category: 'ats',
    hosts: ['ashbyhq.com'],
    website: 'https://www.ashbyhq.com',
    docsUrl: 'https://developers.ashbyhq.com/docs/public-job-posting-api',
    verdict: 'OK with conditions',
    condition: 'Show only listed jobs.',
  },
  RECRUITEE: {
    category: 'ats',
    hosts: ['recruitee.com'],
    website: 'https://recruitee.com',
    verdict: 'Terms not read',
    condition: 'Each company’s public careers listing.',
  },
  WORKABLE: {
    category: 'ats',
    hosts: ['workable.com'],
    website: 'https://www.workable.com',
    verdict: 'Terms not read',
    condition: 'Each company’s public careers listing.',
  },
  SMARTRECRUITERS: {
    category: 'ats',
    hosts: ['smartrecruiters.com'],
    website: 'https://www.smartrecruiters.com',
    docsUrl: 'https://developers.smartrecruiters.com/docs/posting-api',
    verdict: 'Terms not read',
    condition: 'Published jobs only.',
  },
  WORKING_NOMADS: {
    category: 'job_board',
    hosts: ['workingnomads.com'],
    website: 'https://www.workingnomads.com',
    verdict: 'Terms not read',
    condition: 'Check its current terms before approving.',
  },
  WE_WORK_REMOTELY: {
    category: 'job_board',
    hosts: ['weworkremotely.com'],
    website: 'https://weworkremotely.com',
    termsUrl: 'https://weworkremotely.com/remote-job-rss-feed',
    verdict: 'Terms not read',
    condition: 'Check its feed conditions before approving.',
  },
  HUNTER: {
    category: 'people_intelligence',
    hosts: ['hunter.io'],
    website: 'https://hunter.io',
    docsUrl: 'https://hunter.io/api-documentation/v2',
    termsUrl: 'https://hunter.io/terms-of-service',
    verdict: 'Terms not read',
    condition: 'Uses your key and your allowance. Add the key in Knitting’s settings.',
  },
  ENTRACKR: {
    category: 'funding_news',
    hosts: ['entrackr.com'],
    website: 'https://entrackr.com',
    termsUrl: 'https://entrackr.com/page/terms-of-use',
    verdict: 'Not allowed',
    condition: 'Automated collection needs written consent.',
  },
  INC42: {
    category: 'funding_news',
    hosts: ['inc42.com'],
    website: 'https://inc42.com',
    termsUrl: 'https://inc42.com/terms-and-conditions/',
    verdict: 'Not allowed',
    condition: 'Bots need written consent.',
  },
  TECHCRUNCH: {
    category: 'funding_news',
    hosts: ['techcrunch.com'],
    website: 'https://techcrunch.com',
    termsUrl: 'https://techcrunch.com/rss-terms-of-use/',
    verdict: 'OK with conditions',
    condition: 'Show feed text with a link and the name. Never fetch article pages.',
  },
  CAREERS_PAGE: {
    category: 'ats',
    hosts: [],
    website: '',
    verdict: 'Depends on each site',
    condition: 'robots.txt is followed. Check each company’s terms before you add its page.',
  },
  HACKER_NEWS: {
    category: 'job_board',
    hosts: ['hn.algolia.com'],
    website: 'https://news.ycombinator.com',
    docsUrl: 'https://hn.algolia.com/api',
    verdict: 'Terms not read',
    condition: 'The terms section of the search API did not load.',
  },
  REMOTE_OK: {
    category: 'job_board',
    hosts: ['remoteok.com', 'remoteok.io'],
    website: 'https://remoteok.com',
    termsUrl: 'https://remoteok.com/api',
    verdict: 'OK with conditions',
    condition: 'Link back and name Remote OK. No logo use.',
  },
  REMOTIVE: {
    category: 'job_board',
    hosts: ['remotive.com'],
    website: 'https://remotive.com',
    termsUrl: 'https://github.com/remotive-io/remote-jobs-api',
    verdict: 'OK with conditions',
    condition: 'Link back and name Remotive. About 4 requests a day. No reposting to other boards.',
  },
  HIMALAYAS: {
    category: 'job_board',
    hosts: ['himalayas.app'],
    website: 'https://himalayas.app',
    termsUrl: 'https://himalayas.app/api',
    verdict: 'OK with conditions',
    condition: 'Keep its apply link, link back, do not pass jobs to other boards.',
  },
  JOBICY: {
    category: 'job_board',
    hosts: ['jobicy.com'],
    website: 'https://jobicy.com',
    termsUrl: 'https://jobicy.com/jobs-rss-feed',
    verdict: 'OK with conditions',
    condition: 'Credit Jobicy with a link.',
  },
  ARBEITNOW: {
    category: 'job_board',
    hosts: ['arbeitnow.com'],
    website: 'https://www.arbeitnow.com',
    docsUrl: 'https://www.arbeitnow.com/blog/job-board-api',
    termsUrl: 'https://www.arbeitnow.com/terms',
    verdict: 'OK with conditions',
    condition: 'Link back. Personal, non-commercial use.',
  },
  YC_DIRECTORY: {
    category: 'company_intelligence',
    hosts: ['yc-oss.github.io'],
    website: 'https://github.com/yc-oss/api',
    termsUrl: 'https://www.ycombinator.com/legal',
    verdict: 'Not allowed',
    condition: 'An unofficial copy of YC’s list. YC’s terms forbid scraping.',
  },
};

const connectors: Provider[] = SOURCE_CATALOG.map(({ kind, name, policy }) => ({
  key: kind,
  name,
  connector: true,
  access: policy.access,
  stores: policy.allowedFields,
  rateLimit: policy.rateLimit,
  retention: policy.retention,
  ...CONNECTORS[kind],
}));

const link = (
  key: string,
  name: string,
  category: SourceCategory,
  website: string,
  hosts: string[],
  extra: { verdict?: Verdict; termsUrl?: string; condition?: string } = {},
): Provider => ({
  key,
  name,
  category,
  connector: false,
  access: 'open it yourself in your browser',
  website,
  hosts,
  verdict: 'Not researched',
  ...extra,
});

const talent = (key: string, name: string, host: string, condition?: string) =>
  link(key, name, 'talent_network', `https://${host}/`, [host], condition ? { condition } : {});

const site = (category: SourceCategory) => (key: string, name: string, host: string, condition?: string) =>
  link(key, name, category, `https://${host}/`, [host], condition ? { condition } : {});
const contacts = site('people_intelligence');
const company = site('company_intelligence');
const community = site('community');

const TASK_WORK = 'AI task or expert work, not a permanent job.';
const CONTRACT = 'Mostly contract or project work.';

const links: Provider[] = [
  link('LINKEDIN', 'LinkedIn', 'professional_network', 'https://www.linkedin.com', ['linkedin.com'], {
    verdict: 'Not allowed',
    termsUrl: 'https://www.linkedin.com/legal/user-agreement',
    condition: 'Search and message by hand. Paste a profile link to keep it with a person.',
  }),
  link('SALES_NAVIGATOR', 'LinkedIn Sales Navigator', 'professional_network', 'https://business.linkedin.com/sell/sales-navigator', [], {
    verdict: 'Not allowed',
    termsUrl: 'https://www.linkedin.com/help/sales-navigator/answer/a1341387',
  }),
  link('WELLFOUND', 'Wellfound', 'talent_network', 'https://wellfound.com/', ['wellfound.com'], {
    verdict: 'Not allowed',
    termsUrl: 'https://wellfound.com/terms',
  }),
  link('CRUNCHBASE', 'Crunchbase', 'company_intelligence', 'https://www.crunchbase.com/', ['crunchbase.com'], {
    verdict: 'Terms not read',
    termsUrl: 'https://www.crunchbase.com/terms-of-service',
  }),
  link('DEALROOM', 'Dealroom', 'company_intelligence', 'https://dealroom.co/', ['dealroom.co'], {
    verdict: 'Not allowed',
    termsUrl: 'https://dealroom.co/terms-and-conditions',
  }),
  link('F6S', 'F6S', 'company_intelligence', 'https://www.f6s.com/', ['f6s.com'], {
    verdict: 'Not allowed',
    termsUrl: 'https://www.f6s.com/terms',
  }),
  link('FONZI', 'Fonzi Talent', 'talent_network', 'https://talent.fonzi.ai/', ['fonzi.ai']),
  talent('FIKA_JOBS', 'Fika Jobs', 'fikajobs.ai'),
  talent('ARC', 'Arc', 'arc.dev'),
  talent('UNDERDOG', 'Underdog.io', 'underdog.io'),
  talent('BRAINTRUST', 'Braintrust', 'usebraintrust.com', CONTRACT),
  talent('ANDELA', 'Andela', 'andela.com'),
  talent('TOPTAL', 'Toptal', 'toptal.com', CONTRACT),
  talent('HIRED', 'Hired', 'hired.com', 'Check that it is still operating.'),
  talent('LEMON', 'Lemon.io', 'lemon.io', CONTRACT),
  talent('GUN_IO', 'Gun.io', 'gun.io', CONTRACT),
  talent('REVELO', 'Revelo', 'revelo.com'),
  talent('INDEX_DEV', 'Index.dev', 'index.dev'),
  talent('A_TEAM', 'A.Team', 'a.team', CONTRACT),
  talent('DAILY_DEV', 'daily.dev', 'daily.dev', 'A developer community, not a job feed.'),
  talent('MERCOR', 'Mercor', 'mercor.com', TASK_WORK),
  talent('MICRO1', 'micro1', 'micro1.ai', TASK_WORK),
  talent('OUTLIER', 'Outlier', 'outlier.ai', TASK_WORK),
  talent('ALIGNERR', 'Alignerr', 'alignerr.com', TASK_WORK),
  talent('DATA_ANNOTATION', 'DataAnnotation', 'dataannotation.tech', TASK_WORK),
  talent('PARAFORM', 'Paraform', 'paraform.com', 'A marketplace for recruiters.'),
  talent('TURING', 'Turing', 'turing.com'),
  link('WELCOME_TO_THE_JUNGLE', 'Welcome to the Jungle (Otta)', 'talent_network', 'https://www.welcometothejungle.com/', [
    'welcometothejungle.com',
    'otta.com',
  ]),
  link('WORK_AT_A_STARTUP', 'Work at a Startup (Y Combinator)', 'job_board', 'https://www.workatastartup.com/', ['workatastartup.com'], {
    verdict: 'Not allowed',
    termsUrl: 'https://www.ycombinator.com/legal',
  }),
  link('ADZUNA', 'Adzuna', 'job_board', 'https://www.adzuna.in/', ['adzuna.com', 'adzuna.in'], {
    condition: 'Its API needs a free key. Knitting has no reader for it yet.',
  }),
  // No hosts: a company's own page on these can still be added as a careers page.
  link('TEAMTAILOR', 'Teamtailor', 'ats', 'https://www.teamtailor.com/', [], {
    condition: 'Add a company’s page under Discover as a careers page.',
  }),
  link('PERSONIO', 'Personio', 'ats', 'https://www.personio.com/', [], {
    condition: 'Add a company’s page under Discover as a careers page.',
  }),

  contacts('APOLLO', 'Apollo', 'apollo.io', 'Your Free plan refuses people search and email lookup through its API (checked 8 December 2026). Use its website.'),
  contacts('LUSHA', 'Lusha', 'lusha.com'),
  contacts('ROCKETREACH', 'RocketReach', 'rocketreach.co'),
  contacts('CONTACTOUT', 'ContactOut', 'contactout.com'),
  contacts('PROSPEO', 'Prospeo', 'prospeo.io'),
  contacts('PEOPLE_DATA_LABS', 'People Data Labs', 'peopledatalabs.com'),
  contacts('FULLENRICH', 'FullEnrich', 'fullenrich.com'),
  contacts('FINDYMAIL', 'Findymail', 'findymail.com'),
  contacts('SNOV', 'Snov.io', 'snov.io'),
  contacts('UPLEAD', 'UpLead', 'uplead.com'),
  contacts('COGNISM', 'Cognism', 'cognism.com'),
  contacts('ZOOMINFO', 'ZoomInfo', 'zoominfo.com'),
  contacts('SEAMLESS', 'Seamless.AI', 'seamless.ai'),
  contacts('LEADIQ', 'LeadIQ', 'leadiq.com'),
  contacts('SURFE', 'Surfe', 'surfe.com'),
  contacts('CRUSTDATA', 'Crustdata', 'crustdata.com'),
  contacts('CORESIGNAL', 'Coresignal', 'coresignal.com'),

  company('PRODUCT_HUNT', 'Product Hunt', 'producthunt.com', 'Commercial use of its API needs Product Hunt’s permission.'),
  company('GITHUB', 'GitHub', 'github.com', 'Shows technical work, not that anyone is hiring.'),
  company('TRACXN', 'Tracxn', 'tracxn.com', 'Paid subscription.'),
  company('SEC_EDGAR', 'SEC EDGAR', 'sec.gov', 'Public company filings, including Form D funding notices.'),
  company('COMPANIES_HOUSE', 'Companies House', 'company-information.service.gov.uk', 'UK companies only. Its API needs a free key.'),
  company('OPENCORPORATES', 'OpenCorporates', 'opencorporates.com', 'Registry records, not hiring. Its API needs a licence.'),
  link('YOURSTORY', 'YourStory', 'funding_news', 'https://yourstory.com/', ['yourstory.com']),

  community('REDDIT', 'Reddit', 'reddit.com', 'Its API needs approval, and deleted posts must be removed.'),
  community('X', 'X (Twitter)', 'x.com', 'Search through its API is paid.'),
  community('SLACK', 'Slack communities', 'slack.com', 'Only workspaces you have joined.'),
  community('DISCORD', 'Discord communities', 'discord.com', 'Only servers you have joined.'),
  community('INDIE_HACKERS', 'Indie Hackers', 'indiehackers.com'),
  community('DEV_COMMUNITY', 'DEV Community', 'dev.to'),
  community('LATENT_SPACE', 'Latent Space', 'latent.space', 'AI engineering community with a job board.'),
  community('HUGGING_FACE', 'Hugging Face', 'huggingface.co'),
  community('HIVE_INDEX', 'The Hive Index', 'thehiveindex.com', 'A directory of communities.'),
  community('STARTUPS_MAP', 'Startups Map founder communities', 'startupsmap.co.in', 'A directory of communities.'),
];

export const PROVIDERS: Provider[] = [...connectors, ...links];

export const providerByKey = (key: string) => PROVIDERS.find((provider) => provider.key === key);

export const providerForHost = (hostname: string) => {
  const host = hostname.toLowerCase().replace(/\.+$/, '');

  return PROVIDERS.find((provider) => provider.hosts.some((domain) => host === domain || host.endsWith(`.${domain}`)));
};
