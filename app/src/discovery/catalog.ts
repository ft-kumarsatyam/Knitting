// What each source finds and its limits, in the words the screen shows. Pure.
import { type SourcePolicy, type SourceKind } from 'src/discovery/types';

export type SourceDefinition = {
  kind: SourceKind;
  name: string;
  finds: 'Jobs' | 'Companies' | 'People';
  limits: string;
  policy: SourcePolicy;
};

const FEED_LIMITS = 'Funding headlines only. Check the company name.';

// No source's terms have been reviewed. Only the owner fills in a date.
const policy = (access: string, allowedFields: string): SourcePolicy => ({
  access,
  termsReviewedOn: null,
  allowedFields,
  // What http/fetcher.ts and run.ts enforce.
  rateLimit: 'one request at a time, a second apart; 5 minutes between runs',
  retention: 'until you delete it; nothing expires on its own',
});

const BOARD_POLICY = policy(
  'public job board API',
  'job title, link, location, work arrangement, employment type, stated pay, description, posting date',
);
const FEED_POLICY = policy('public RSS feed, following robots.txt', 'headline, link, short excerpt, company name, amount, round, date');

// All ask for a link back and their name as the source; they are asked only a few times a day.
const remotePolicy = (access: string): SourcePolicy => ({
  ...policy(access, 'company name, role title, location, employment type, stated pay, description, link and date'),
  rateLimit: 'at most once every 6 hours',
});

export const SOURCE_CATALOG: SourceDefinition[] = [
  {
    kind: 'GREENHOUSE',
    name: 'Greenhouse',
    finds: 'Jobs',
    limits: 'One company board at a time. Remote and pay only when the posting states them.',
    policy: BOARD_POLICY,
  },
  { kind: 'LEVER', name: 'Lever', finds: 'Jobs', limits: 'One company board at a time. Pay only when published.', policy: BOARD_POLICY },
  { kind: 'ASHBY', name: 'Ashby', finds: 'Jobs', limits: 'One company board at a time. Pay only when published.', policy: BOARD_POLICY },
  { kind: 'RECRUITEE', name: 'Recruitee', finds: 'Jobs', limits: 'One company board at a time.', policy: BOARD_POLICY },
  { kind: 'WORKABLE', name: 'Workable', finds: 'Jobs', limits: 'One company board at a time.', policy: BOARD_POLICY },
  {
    kind: 'SMARTRECRUITERS',
    name: 'SmartRecruiters',
    finds: 'Jobs',
    limits: 'One company board at a time. No descriptions or pay.',
    policy: BOARD_POLICY,
  },
  { kind: 'ENTRACKR', name: 'Entrackr', finds: 'Companies', limits: FEED_LIMITS, policy: FEED_POLICY },
  { kind: 'INC42', name: 'Inc42', finds: 'Companies', limits: FEED_LIMITS, policy: FEED_POLICY },
  {
    kind: 'TECHCRUNCH',
    name: 'TechCrunch',
    finds: 'Companies',
    limits: `${FEED_LIMITS} Excerpts are short, so amounts are often missing.`,
    policy: FEED_POLICY,
  },
  {
    kind: 'CAREERS_PAGE',
    name: 'Careers page',
    finds: 'Jobs',
    limits: 'Public pages only. No logins, no JavaScript. Reads only structured job data and board links.',
    policy: policy('public web page, following robots.txt', 'structured job data and job board links'),
  },
  {
    kind: 'HACKER_NEWS',
    name: 'Hacker News Who is hiring',
    finds: 'Jobs',
    limits: 'Latest monthly thread, engineering roles. Posts are free text, so check each row. Addresses only when written plainly.',
    policy: policy(
      'public HN Search (Algolia) API',
      'company name and website, role title, location, employment type, post text, link and date, email addresses written in the post',
    ),
  },
  {
    kind: 'REMOTE_OK',
    name: 'Remote OK',
    finds: 'Jobs',
    limits: 'Source: Remote OK. Engineering roles only; every row links back to Remote OK. Pay as listed there, currency not stated.',
    policy: remotePolicy('Remote OK public API'),
  },
  {
    kind: 'REMOTIVE',
    name: 'Remotive',
    finds: 'Jobs',
    limits: 'Source: Remotive. Engineering roles only; every row links back to Remotive. Its listings are a day behind.',
    policy: remotePolicy('Remotive public API'),
  },
  {
    kind: 'HIMALAYAS',
    name: 'Himalayas',
    finds: 'Jobs',
    limits: 'Source: Himalayas. Newest 20 matches for "engineer"; apply through the Himalayas link. Countries and time zones as listed.',
    policy: remotePolicy('Himalayas public API'),
  },
  {
    kind: 'JOBICY',
    name: 'Jobicy',
    finds: 'Jobs',
    limits: 'Source: Jobicy. Engineering roles from the last 7 days; every row links back to Jobicy. Eligible places as listed.',
    policy: remotePolicy('Jobicy public API'),
  },
  {
    kind: 'ARBEITNOW',
    name: 'Arbeitnow',
    finds: 'Jobs',
    limits: 'Source: Arbeitnow. Mostly Germany, remote and on-site. Engineering titles in English only. Personal, non-commercial use.',
    policy: remotePolicy('Arbeitnow public API'),
  },
  {
    kind: 'YC_DIRECTORY',
    name: 'Y Combinator directory',
    finds: 'Companies',
    limits:
      'An unofficial copy (yc-oss), not run by Y Combinator. Companies only: no people or contact details. Active companies with a website; 11-50 people in the United States unless you choose otherwise.',
    policy: {
      ...policy(
        'yc-oss public JSON file; ycombinator.com is never opened',
        'company name, website, directory link, team size, locations, batch, stated remote and hiring, one-line summary',
      ),
      rateLimit: 'at most once a day',
    },
  },
  {
    kind: 'WORKING_NOMADS',
    name: 'Working Nomads',
    finds: 'Jobs',
    limits: 'Source: Working Nomads. Engineering roles only; every row links back.',
    policy: remotePolicy('Working Nomads public feed'),
  },
  {
    kind: 'WE_WORK_REMOTELY',
    name: 'We Work Remotely',
    finds: 'Jobs',
    limits: 'Source: We Work Remotely. Programming jobs from its newest listings; every row links back.',
    policy: remotePolicy('We Work Remotely RSS feed, following robots.txt'),
  },
  {
    kind: 'HUNTER',
    name: 'Hunter people search',
    finds: 'People',
    limits:
      'One company domain at a time: up to 10 people in leadership, engineering, management and HR. Each search uses your Hunter allowance and runs only when you start it.',
    policy: {
      ...policy('Hunter API, with your key', 'name, job title, work email, profile link, the public page it was seen on'),
      rateLimit: 'the same company at most once an hour',
    },
  },
];

export const policyLine = ({ termsReviewedOn, access, allowedFields, rateLimit, retention }: SourcePolicy) =>
  `Terms: ${termsReviewedOn ? `reviewed ${termsReviewedOn}` : 'not reviewed'}. Access: ${access}. Stores: ${allowedFields}. Rate: ${rateLimit}. Kept ${retention}.`;

export const sourceName = (kind: SourceKind) => SOURCE_CATALOG.find((source) => source.kind === kind)?.name ?? kind;
