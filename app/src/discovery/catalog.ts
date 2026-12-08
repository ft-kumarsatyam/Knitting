// What each source finds and its limits, in the words the screen shows. Pure.
import { type SourceKind } from 'src/discovery/types';

export type SourceDefinition = {
  kind: SourceKind;
  name: string;
  finds: 'Jobs' | 'Companies';
  limits: string;
};

const FEED_LIMITS = 'Funding headlines only. Check the company name. Publisher reuse terms not checked yet.';

export const SOURCE_CATALOG: SourceDefinition[] = [
  {
    kind: 'GREENHOUSE',
    name: 'Greenhouse',
    finds: 'Jobs',
    limits: 'One company board at a time. Remote and pay only when the posting states them.',
  },
  { kind: 'LEVER', name: 'Lever', finds: 'Jobs', limits: 'One company board at a time. Pay only when published.' },
  { kind: 'ASHBY', name: 'Ashby', finds: 'Jobs', limits: 'One company board at a time. Pay only when published.' },
  { kind: 'ENTRACKR', name: 'Entrackr', finds: 'Companies', limits: FEED_LIMITS },
  { kind: 'INC42', name: 'Inc42', finds: 'Companies', limits: FEED_LIMITS },
  {
    kind: 'TECHCRUNCH',
    name: 'TechCrunch',
    finds: 'Companies',
    limits: `${FEED_LIMITS} Excerpts are short, so amounts are often missing.`,
  },
  {
    kind: 'CAREERS_PAGE',
    name: 'Careers page',
    finds: 'Jobs',
    limits: 'Public pages only. No logins, no JavaScript. Reads only structured job data and board links.',
  },
];

export const sourceName = (kind: SourceKind) => SOURCE_CATALOG.find((source) => source.kind === kind)?.name ?? kind;
