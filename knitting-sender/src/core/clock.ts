/** Injected so tests can stand on either side of a month or day boundary. */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();

const kolkataDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** `YYYY-MM-DD` for the calendar day in Asia/Kolkata. */
export const kolkataDayKey = (at: Date): string => {
  const parts = Object.fromEntries(kolkataDate.formatToParts(at).map((part) => [part.type, part.value]));

  return `${parts.year}-${parts.month}-${parts.day}`;
};

/** `YYYY-MM` for the calendar month in Asia/Kolkata. */
export const kolkataMonthKey = (at: Date): string => kolkataDayKey(at).slice(0, 7);
