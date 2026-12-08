// Automatic checking of the sources the owner opted in. It uses the same run and import as the
// Discover screen, and adds only what the preview would have ticked: new, never possible duplicates.
import { type CrmClient, listRecords, updateRecord } from 'src/discovery/crm';
import { type Fetcher } from 'src/discovery/http/fetcher';
import { importCandidates } from 'src/discovery/import';
import { ABANDONED_AFTER_MS, runSources } from 'src/discovery/run';
import { blockedReason, gatedPay, readRules } from 'src/discovery/source-rules';
import { isRole } from 'src/discovery/sources/hacker-news';
import { type Candidate, type RunResult, type SourceKind } from 'src/discovery/types';

const HOUR = 3_600_000;

export const HOURS_BETWEEN_CHECKS = 6;
// Covers refusals (401, 403, 429) and every other failure.
export const HOURS_AFTER_FAILURE = 24;
export const MAX_SOURCES_PER_TICK = 3;
// No further source is started after this, so the one running can finish inside the time limit.
export const START_CUTOFF_MS = 100_000;
// Rows looked at per source and tick. New ones come first, so the rest follow next time.
const ROWS_PER_SOURCE = 200;

export type ScheduleDependencies = {
  client: CrmClient;
  fetcher: Fetcher;
  now: () => Date;
  elapsedMs: () => number;
};

const time = (value: unknown) => (typeof value === 'string' ? Date.parse(value) : 0);

// The directory is one large file, rebuilt daily.
export const HOURS_BETWEEN_YC_CHECKS = 24;

export const dueSources = (sources: any[], now: Date): any[] => {
  // Every saved set of YC filters reads the same file, so they share one daily request.
  const ycAskedAt = Math.max(0, ...sources.filter(({ kind }) => kind === 'YC_DIRECTORY').map(({ lastRunAt }) => time(lastRunAt) || 0));
  const ycRested = !(ycAskedAt > now.getTime() - HOURS_BETWEEN_YC_CHECKS * HOUR);

  const due = sources
    .filter((source) => {
      const usual = source.kind === 'YC_DIRECTORY' ? HOURS_BETWEEN_YC_CHECKS : HOURS_BETWEEN_CHECKS;
      const hours = source.lastState === 'FAILED' ? HOURS_AFTER_FAILURE : usual;

      return (
        source.runOnSchedule === true &&
        source.isEnabled !== false &&
        // Paid for each time, even if the box was ticked in the record itself.
        source.kind !== 'HUNTER' &&
        (source.kind !== 'YC_DIRECTORY' || ycRested) &&
        // Jobicy asks that timed requests avoid the first minute of an hour.
        !(source.kind === 'JOBICY' && now.getUTCMinutes() === 0) &&
        source.sourceKey === `${source.kind}:${source.handle}` &&
        !(time(source.retryAfterAt) > now.getTime()) &&
        !(time(source.runningSince) > now.getTime() - ABANDONED_AFTER_MS) &&
        !(time(source.lastRunAt) > now.getTime() - hours * HOUR)
      );
    })
    // Longest unchecked first.
    .sort((a, b) => time(a.lastRunAt) - time(b.lastRunAt));
  const firstYc = due.find(({ kind }) => kind === 'YC_DIRECTORY');

  return due.filter((source) => source.kind !== 'YC_DIRECTORY' || source === firstYc);
};

// Job boards list every vacancy; only engineering ones are added without being looked at.
const engineering = ({ job }: Candidate) => !job || isRole(job.title);

const importFound = async ({ client, fetcher, now }: ScheduleDependencies, source: any, result: RunResult) => {
  const chosen = result.preview.rows.filter((row) => row.selectedByDefault).map((row) => row.candidate);
  const lines = result.sources.map((outcome) => `${outcome.label}: ${outcome.message}`);

  if (chosen.length === 0) return 0;

  try {
    const { created, signalsAdded, failed } = await importCandidates(client, chosen, {
      enrichJobs: gatedPay(client, fetcher, now),
    });

    lines.push(
      `Added automatically: ${created.jobs} jobs, ${created.companies} companies, ${created.people} people, ` +
        `${created.contactMethods} addresses, ${signalsAdded} hiring signals.`,
      ...(failed.length > 0 ? [`${failed.length} not saved: ${failed[0].message}`] : []),
    );
    await updateRecord(client, 'discoveryRun', result.runId, {
      message: lines.join('\n').slice(0, 2000),
      ...(failed.length > 0 ? { state: 'PARTLY_DONE', errorCount: failed.length } : {}),
    });

    return created.jobs + created.companies + created.people + created.contactMethods;
  } catch (error) {
    const message = 'The results could not be saved.';

    await updateRecord(client, 'discoveryRun', result.runId, {
      state: 'FAILED',
      errorCount: 1,
      finishedAt: now().toISOString(),
      message: [...lines, message].join('\n').slice(0, 2000),
    });
    await updateRecord(client, 'discoverySource', source.id, { lastState: 'FAILED', lastMessage: `unreadable: ${message}` });
    throw error;
  }
};

export const runScheduledDiscovery = async (dependencies: ScheduleDependencies) => {
  const { client, fetcher, now, elapsedMs } = dependencies;
  const saved = await listRecords(
    client,
    'discoverySources',
    {
      name: true,
      sourceKey: true,
      kind: true,
      handle: true,
      isEnabled: true,
      runOnSchedule: true,
      runningSince: true,
      lastRunAt: true,
      lastState: true,
      retryAfterAt: true,
      companyId: true,
    },
    {},
  );
  const summary = { checked: 0, added: 0, failed: 0 };
  const rules = await readRules(client);
  // Left out before the slice, so sources waiting for a review do not use up the places.
  const allowed = saved.filter((source) => !blockedReason(rules, source.kind, now()));

  for (const source of dueSources(allowed, now()).slice(0, MAX_SOURCES_PER_TICK)) {
    if (elapsedMs() >= START_CUTOFF_MS) break;

    summary.checked += 1;

    try {
      // A saved source is named "{kind} · {company}".
      const companyName = String(source.name ?? '').split(' · ').slice(1).join(' · ');
      const result = await runSources(
        { client, fetcher, now },
        {
          sources: [
            {
              kind: source.kind as SourceKind,
              handle: source.handle,
              ...(source.companyId ? { companyId: source.companyId } : {}),
              ...(companyName ? { companyName } : {}),
            },
          ],
          criteria: { limit: ROWS_PER_SOURCE },
        },
        { keep: engineering, namePrefix: 'Automatic: ' },
      );
      const [outcome] = result.sources;

      if (outcome.status === 'FAILED') {
        summary.failed += 1;

        // The run leaves these unrecorded; without a time they would be tried again every tick.
        if (['not set up', 'never fetched', 'unsafe address', 'not approved'].includes(outcome.reason ?? '')) {
          await updateRecord(client, 'discoverySource', source.id, {
            lastRunAt: now().toISOString(),
            lastState: 'FAILED',
            lastMessage: `${outcome.reason}: ${outcome.message}`,
          });
        }
      } else {
        summary.added += await importFound(dependencies, source, result);
      }
    } catch {
      // One source failing must not stop the others. What happened is on its run.
      summary.failed += 1;
    }
  }

  return summary;
};
