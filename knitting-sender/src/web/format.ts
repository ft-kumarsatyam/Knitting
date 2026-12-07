import type { MessageStatus } from '../core/states.ts';

const IST = 'Asia/Kolkata';

const dateFormat = new Intl.DateTimeFormat('en-GB', { timeZone: IST, day: 'numeric', month: 'short', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('en-GB', { timeZone: IST, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const secondsFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** "8 Dec 2026" */
export const istDate = (at: Date): string => dateFormat.format(at);
/** "14:32" */
export const istTime = (at: Date): string => timeFormat.format(at);
export const istTimeSeconds = (at: Date): string => secondsFormat.format(at);
/** "8 Dec 2026, 14:32 IST" */
export const istDateTime = (at: Date): string => `${istDate(at)}, ${istTime(at)} IST`;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-12" -> "December 2026" */
export const monthLabel = (monthKey: string): string => {
  const [year, month] = monthKey.split('-').map(Number);

  return `${MONTHS[(month ?? 1) - 1]} ${year}`;
};

/** "2026-12" -> "1 January" */
export const nextMonthStart = (monthKey: string): string => {
  const month = Number(monthKey.split('-')[1]);

  return `1 ${MONTHS[month % 12]}`;
};

export const STATUS_WORDS: Record<MessageStatus, { word: string; glyph: string; color: string }> = {
  draft: { word: 'Draft', glyph: '✎', color: 'gray' },
  pending_approval: { word: 'Waiting for approval', glyph: '◷', color: 'yellow' },
  approved: { word: 'Approved', glyph: '✓', color: 'turquoise' },
  sending: { word: 'Sending', glyph: '…', color: 'gray' },
  sent: { word: 'Sent', glyph: '➤', color: 'green' },
  failed: { word: 'Not sent', glyph: '✕', color: 'red' },
  unknown: { word: 'Result unknown', glyph: '!', color: 'orange' },
  rejected: { word: 'Rejected', glyph: '✕', color: 'gray' },
  cancelled: { word: 'Cancelled', glyph: '⊘', color: 'gray' },
  bounced: { word: 'Bounced', glyph: '↩', color: 'red' },
  replied: { word: 'Replied', glyph: '↪', color: 'green' },
};

// Tag colours from DESIGN_SPEC 3.4: only Valid is green, so a colour never says "can be sent to" on its own.
export const VERIFICATION_WORDS: Record<string, { word: string; glyph: string; color: string }> = {
  VALID: { word: 'Valid', glyph: '✓', color: 'green' },
  UNVERIFIED: { word: 'Unverified', glyph: '✕', color: 'gray' },
  UNKNOWN: { word: 'Unknown', glyph: '?', color: 'gray' },
  RISKY: { word: 'Risky', glyph: '!', color: 'orange' },
  CATCH_ALL: { word: 'Catch all', glyph: '!', color: 'orange' },
  ROLE_BASED: { word: 'Role based', glyph: '!', color: 'yellow' },
  INVALID: { word: 'Invalid', glyph: '✕', color: 'red' },
  DISPOSABLE: { word: 'Disposable', glyph: '✕', color: 'red' },
};

export const verificationWord = (state: string) => VERIFICATION_WORDS[state] ?? { word: state, glyph: '?', color: 'gray' };

export const SUPPRESSION_WORDS: Record<string, string> = {
  opt_out: 'Opt-out',
  complaint: 'Complaint',
  bounce: 'Bounce',
  manual: 'Manual',
};

// Hidden-character marking lives in hidden.ts (by Unicode category, T12); re-exported for existing callers.
export { countHidden, hiddenName, markHiddenText, splitHidden } from './hidden.ts';

export const extractLinks = (text: string): string[] => [...new Set(text.match(/https?:\/\/[^\s<>"')\]]+/g) ?? [])];

export const wordCount = (text: string): number => (text.trim() === '' ? 0 : text.trim().split(/\s+/).length);
