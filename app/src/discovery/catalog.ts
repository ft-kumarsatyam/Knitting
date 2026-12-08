// What each source finds and its limits, in the words the screen shows. Pure.
import { type SourcePolicy, type SourceKind } from 'src/discovery/types';

export type SourceDefinition = {
  kind: SourceKind;
  name: string;
  finds: 'Jobs' | 'Companies';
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
];

export const policyLine = ({ termsReviewedOn, access, allowedFields, rateLimit, retention }: SourcePolicy) =>
  `Terms: ${termsReviewedOn ? `reviewed ${termsReviewedOn}` : 'not reviewed'}. Access: ${access}. Stores: ${allowedFields}. Rate: ${rateLimit}. Kept ${retention}.`;

export const sourceName = (kind: SourceKind) => SOURCE_CATALOG.find((source) => source.kind === kind)?.name ?? kind;
