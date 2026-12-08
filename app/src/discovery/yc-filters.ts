// The choices of the Y Combinator directory source. A saved source keeps them as its handle.
// Pure: the screen uses it too.
export type YcFilters = { minSize: number; maxSize: number; country: string; remoteOnly: boolean; hiringOnly: boolean };

export const YC_COUNTRY = 'United States of America';

export const YC_DEFAULTS: YcFilters = { minSize: 11, maxSize: 50, country: YC_COUNTRY, remoteOnly: false, hiringOnly: false };

export const encodeYcFilters = ({ minSize, maxSize, country, remoteOnly, hiringOnly }: YcFilters) =>
  [
    `size=${minSize}-${maxSize}`,
    `country=${country.replace(/[;=]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)}`,
    `remote=${remoteOnly ? 'yes' : 'no'}`,
    `hiring=${hiringOnly ? 'yes' : 'no'}`,
  ].join(';');

// No handle means the defaults. Undefined for a handle that is not one of these.
export const decodeYcFilters = (handle: string | null | undefined): YcFilters | undefined => {
  const text = (handle ?? '').trim();

  if (!text) return { ...YC_DEFAULTS };

  const match = /^size=(\d{1,6})-(\d{1,6});country=([^;=]*);remote=(yes|no);hiring=(yes|no)$/.exec(text);

  if (!match) return undefined;

  const [, min, max, country, remote, hiring] = match;
  const filters = {
    minSize: Number(min),
    maxSize: Number(max),
    country: country.trim(),
    remoteOnly: remote === 'yes',
    hiringOnly: hiring === 'yes',
  };

  return filters.minSize >= 1 && filters.maxSize >= filters.minSize ? filters : undefined;
};

export const describeYcFilters = ({ minSize, maxSize, country, remoteOnly, hiringOnly }: YcFilters) =>
  [`${minSize}-${maxSize} people`, country || 'any country', remoteOnly && 'remote only', hiringOnly && 'hiring only']
    .filter(Boolean)
    .join(', ');
