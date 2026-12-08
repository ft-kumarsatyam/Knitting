// What the home page adds for M2: new jobs, failed sources and the latest discovery runs.
// Loaded apart from the main counts so a failure here never hides the rest of the page.
import { fetchRuns, type RunRecord } from 'src/components/discover-model';

export type OverviewExtras = {
  newJobs: number;
  // The start of "new", so the list can be filtered to the same jobs.
  newJobsSince: string;
  failedSources: number;
  recentRuns: RunRecord[];
};

type QueryClient = { query: (selection: any) => Promise<any> };

export const NEW_JOB_DAYS = 7;
export const RECENT_RUNS = 3;

const count = async (client: QueryClient, plural: string, filter: object): Promise<number> => {
  const result = await client.query({ [plural]: { __args: { filter }, totalCount: true } });

  return result?.[plural]?.totalCount ?? 0;
};

export const fetchOverviewExtras = async (client: QueryClient, now: Date): Promise<OverviewExtras> => {
  const since = new Date(now.getTime() - NEW_JOB_DAYS * 86_400_000).toISOString();
  const [newJobs, failedSources, runs] = await Promise.all([
    count(client, 'jobOpenings', { firstSeenAt: { gte: since }, listingState: { in: ['ACTIVE', 'UNKNOWN'] } }),
    count(client, 'discoverySources', { lastState: { eq: 'FAILED' } }),
    fetchRuns(client, undefined, RECENT_RUNS),
  ]);

  return { newJobs, newJobsSince: since, failedSources, recentRuns: runs.runs };
};
