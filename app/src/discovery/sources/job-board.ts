// What the job board adapters share.
import { SourceError } from 'src/discovery/http/fetcher';
import { cleanBlock, cleanLine, htmlToText, truncate } from 'src/discovery/text';
import { type BoardKind, type Candidate, type JobDraft, type RemotePolicy } from 'src/discovery/types';
import { boardPageUrl } from 'src/discovery/urls';

export type BoardContext = { handle: string; companyName: string; companyId?: string; now: Date };

export const BOARD_NAMES: Record<BoardKind, string> = {
  GREENHOUSE: 'Greenhouse',
  LEVER: 'Lever',
  ASHBY: 'Ashby',
  RECRUITEE: 'Recruitee',
  WORKABLE: 'Workable',
  SMARTRECRUITERS: 'SmartRecruiters',
};

export const parseJson = (body: string, source: string): any => {
  try {
    return JSON.parse(body);
  } catch {
    throw new SourceError('unreadable', `${source} sent an answer that could not be read.`);
  }
};

export const unexpected = (source: string) =>
  new SourceError('unreadable', `${source} answered in a format Knitting does not know.`);

// Used only on a short location or title that the board published, never on a description.
export const statedRemotePolicy = (text: string): RemotePolicy => {
  if (/\b(no|not|non)[\s-]+remote\b/i.test(text)) return 'UNKNOWN';

  const found = [
    /\bremote\b/i.test(text) && 'REMOTE',
    /\bhybrid\b/i.test(text) && 'HYBRID',
    /\bon[\s-]?site\b/i.test(text) && 'ONSITE',
  ].filter(Boolean) as RemotePolicy[];

  // "Remote or hybrid" does not say which.
  return found.length === 1 ? found[0] : 'UNKNOWN';
};

export const description = (html: string) => cleanBlock(htmlToText(html)) || undefined;

export const formatPay = (currency: unknown, min: unknown, max: unknown, interval?: unknown): string | undefined => {
  const numbers = [min, max].filter((value): value is number => typeof value === 'number' && value > 0);

  if (numbers.length === 0) return undefined;

  const range = [...new Set(numbers)].map((value) => value.toLocaleString('en-US')).join(' - ');

  return cleanLine([currency, range, interval].filter(Boolean).join(' '), 100);
};

export const jobCandidate = (kind: BoardKind, context: BoardContext, id: string, job: JobDraft): Candidate => {
  const { handle, companyName, companyId, now } = context;
  const externalKey = `${kind.toLowerCase()}:${handle}:${id}`;
  const board = `${BOARD_NAMES[kind]} board "${handle}"`;
  const excerpt = job.description ? ` "${truncate(cleanLine(job.description, 500), 160)}"` : '';

  return {
    key: externalKey,
    origin: kind,
    provenance: {
      sourceUrl: job.url ?? boardPageUrl(kind, handle),
      retrievedAt: now.toISOString(),
      evidence: cleanLine(`${board} lists "${job.title}"${job.location ? ` in ${job.location}` : ''}.${excerpt}`, 300),
    },
    company: { id: companyId, name: companyName, careersUrl: boardPageUrl(kind, handle) },
    job: { ...job, externalKey, atsProvider: BOARD_NAMES[kind] },
  };
};
