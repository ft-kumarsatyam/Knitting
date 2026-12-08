// The shortlist's two settings. No imports: the app config and the screens use this too.
export const SHORTLIST_VARIABLES = {
  size: 'KNITTING_SHORTLIST_SIZE',
  schedule: 'KNITTING_SHORTLIST_SCHEDULE',
} as const;

export const DEFAULT_SHORTLIST_SIZE = 3;
export const MAX_SHORTLIST_SIZE = 10;

export type ShortlistSettings = { size: number; scheduled: boolean; problem?: string };

export const readShortlistSettings = (values: Record<string, string | undefined>): ShortlistSettings => {
  const raw = values[SHORTLIST_VARIABLES.size]?.trim();
  const size = raw ? Number(raw) : DEFAULT_SHORTLIST_SIZE;
  const valid = Number.isInteger(size) && size >= 1;

  return {
    size: valid ? Math.min(size, MAX_SHORTLIST_SIZE) : DEFAULT_SHORTLIST_SIZE,
    // Only the word "on" turns the schedule on.
    scheduled: values[SHORTLIST_VARIABLES.schedule]?.trim().toLowerCase() === 'on',
    ...(valid ? {} : { problem: `${SHORTLIST_VARIABLES.size} is not a whole number of 1 or more.` }),
  };
};
