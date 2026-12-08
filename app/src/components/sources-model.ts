// Words and grouping for the Sources page. Pure, so tests can use it without the CRM.
import { formatDate } from 'src/components/discover-model';
import { type StatusDisplay } from 'src/components/ui';
import { type RegistryEntry, type ReviewStatus, type SourceCategory } from 'src/discovery/api';

export const SOURCES_TEXT = {
  title: 'Sources',
  subtitle: 'Knitting reads a source only after you have checked its terms and approved it.',
  verdictNote: '“Read as” is a reading of public pages from December 2026, not legal advice. Open the terms yourself.',
  unaffected: 'Adding by hand and importing your own files need no approval.',
  paid: 'The Hunter and Claude keys are entered under Settings, Applications, Knitting.',
};

export const CATEGORY_LABELS: Record<SourceCategory, string> = {
  job_board: 'Job board',
  ats: 'Company job pages',
  company_intelligence: 'Company information',
  funding_news: 'Funding news',
  professional_network: 'Professional network',
  talent_network: 'Talent network',
  people_intelligence: 'People and contacts',
  community: 'Community',
};

export const REVIEW_LABELS: Record<ReviewStatus, string> = {
  UNREVIEWED: 'Not reviewed',
  APPROVED: 'Approved',
  RESTRICTED: 'Restricted',
  MANUAL_ONLY: 'Manual only',
  DISABLED: 'Disabled',
};

export const entryStatus = (entry: RegistryEntry): StatusDisplay => {
  if (!entry.connector) return { word: 'Manual only', glyph: '↗', tone: 'gray' };
  if (!entry.blocked) return { word: 'On', glyph: '✓', tone: 'green' };
  if (entry.reviewStatus === 'UNREVIEWED') return { word: 'Not reviewed', glyph: '○', tone: 'orange' };

  return { word: entry.reviewStatus === 'APPROVED' ? 'Off' : REVIEW_LABELS[entry.reviewStatus], glyph: '⊘', tone: 'gray' };
};

export const groupSources = (entries: RegistryEntry[]) =>
  [
    {
      title: 'Needs your review',
      description: 'Off until you decide.',
      entries: entries.filter((entry) => entry.connector && entry.reviewStatus === 'UNREVIEWED'),
    },
    { title: 'On', description: 'Knitting may read these.', entries: entries.filter((entry) => entry.connector && !entry.blocked) },
    {
      title: 'Off or restricted',
      description: undefined,
      entries: entries.filter((entry) => entry.connector && entry.blocked && entry.reviewStatus !== 'UNREVIEWED'),
    },
    // Knitting has no reader for these. They are many, so one section for each kind.
    ...(Object.keys(CATEGORY_LABELS) as SourceCategory[]).map((category) => ({
      title: `Open it yourself: ${CATEGORY_LABELS[category].toLowerCase()}`,
      description: undefined,
      entries: entries.filter((entry) => !entry.connector && entry.category === category),
    })),
  ].filter((group) => group.entries.length > 0);

export const pausedNotice = (entries: RegistryEntry[]): string | undefined => {
  const paused = entries.reduce((total, entry) => total + entry.paused, 0);

  return paused === 0
    ? undefined
    : `${paused} ${paused === 1 ? 'source set to check automatically is' : 'sources set to check automatically are'} paused until approved.`;
};

// One click is enough only where the terms were not read as forbidding it.
export const canQuickApprove = (entry: RegistryEntry) =>
  entry.connector && entry.reviewStatus === 'UNREVIEWED' && entry.verdict !== 'Not allowed';

export const reviewedLine = (entry: RegistryEntry) =>
  entry.reviewedOn ? `Reviewed ${formatDate(`${entry.reviewedOn}T12:00:00`) ?? entry.reviewedOn}` : undefined;

// The owner's own calendar day, which is what they attest to.
export const localDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export type ReviewForm = { reviewStatus: ReviewStatus; reviewedOn: string; reviewNote: string };

export const newReviewForm = (entry: RegistryEntry, today: string): ReviewForm => ({
  reviewStatus: entry.reviewStatus === 'UNREVIEWED' ? 'APPROVED' : entry.reviewStatus,
  reviewedOn: today,
  reviewNote: entry.reviewNote ?? '',
});
