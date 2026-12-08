import { type CrmClient, createRecord, createRecords, readSnapshot, updateRecord } from 'src/discovery/crm';
import { planImport } from 'src/discovery/plan';
import { type Candidate, type ImportResult, type PreviewResult } from 'src/discovery/types';

export const MAX_CANDIDATES_PER_CALL = 500;

export const previewCandidates = async (client: CrmClient, candidates: Candidate[]): Promise<PreviewResult> =>
  planImport(candidates, await readSnapshot(client), { mode: 'preview' }).preview;

export type ImportDependencies = {
  // Adds details that need one more request per record, such as Greenhouse pay. Only for new jobs.
  enrichJobs?: (jobs: any[]) => Promise<void>;
};

// Plans again against the CRM as it is now, so importing the same rows twice adds nothing.
export const importCandidates = async (
  client: CrmClient,
  candidates: Candidate[],
  { enrichJobs }: ImportDependencies = {},
): Promise<ImportResult> => {
  if (candidates.length > MAX_CANDIDATES_PER_CALL) {
    throw new Error(`Import at most ${MAX_CANDIDATES_PER_CALL} rows at a time.`);
  }

  const { preview, operations } = planImport(candidates, await readSnapshot(client), { mode: 'import' });
  const result: ImportResult = {
    created: { companies: 0, people: 0, contactMethods: 0, jobs: 0 },
    signalsAdded: 0,
    skipped: preview.rows
      .filter((row) => row.adds.length === 0)
      .map((row) => ({ key: row.key, reason: row.notes[0] ?? 'Already in Knitting.' })),
    failed: [],
  };
  const lost = new Set<string>();

  const create = async (
    singular: string,
    plural: string,
    entries: { key: string; data: any }[],
    counter: keyof ImportResult['created'],
  ) => {
    const ready = entries.filter(({ key, data }) => {
      const parentMissing = lost.has(data.companyId) || lost.has(data.personId);

      if (parentMissing) {
        lost.add(data.id);
        result.failed.push({ key, message: 'Not saved because the record it belongs to was refused.' });
      }

      return !parentMissing;
    });
    const failures = await createRecords(
      client,
      singular,
      plural,
      ready.map(({ data }) => data),
    );

    for (const { key, data } of ready) {
      const message = failures.get(data.id);

      if (message === undefined) continue;

      lost.add(data.id);
      result.failed.push({ key, message });
    }

    result.created[counter] += ready.length - failures.size;
  };

  await enrichJobs?.(operations.jobs.map(({ data }) => data));

  await create('company', 'companies', operations.companies, 'companies');
  await create('person', 'people', operations.people, 'people');
  await create('contactMethod', 'contactMethods', operations.contactMethods, 'contactMethods');
  await create('jobOpening', 'jobOpenings', operations.jobs, 'jobs');

  for (const [id, { keys, data }] of operations.companyUpdates) {
    try {
      await updateRecord(client, 'company', id, data);
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 200) : 'refused by the CRM';

      result.failed.push(...keys.map((key) => ({ key, message })));
    }
  }

  const failed = new Set(result.failed.map(({ key }) => key));

  result.signalsAdded = preview.rows.filter((row) => row.adds.includes('signal') && !failed.has(row.key)).length;

  const saved = preview.rows.filter((row) => !failed.has(row.key));

  result.matched = {
    new: saved.filter((row) => row.match === 'NEW').length,
    duplicates: saved.filter((row) => row.match === 'EXISTS' || row.match === 'POSSIBLE_DUPLICATE').length,
  };

  return result;
};

// A CSV import is listed with the source runs. Later chunks of the same file add to that entry.
export const recordImportRun = async (
  client: CrmClient,
  { runId, name, now, result, rows }: { runId?: string; name: string; now: Date; result: ImportResult; rows: number },
): Promise<string> => {
  let previous = { foundCount: 0, newCount: 0, duplicateCount: 0, errorCount: 0 };

  if (runId) {
    const found = await client.query({
      discoveryRun: {
        __args: { filter: { id: { eq: runId } } },
        foundCount: true,
        newCount: true,
        duplicateCount: true,
        errorCount: true,
      },
    });

    previous = {
      foundCount: found.discoveryRun?.foundCount ?? 0,
      newCount: found.discoveryRun?.newCount ?? 0,
      duplicateCount: found.discoveryRun?.duplicateCount ?? 0,
      errorCount: found.discoveryRun?.errorCount ?? 0,
    };
  }

  const errorCount = previous.errorCount + result.failed.length;
  const data = {
    foundCount: previous.foundCount + rows,
    newCount: previous.newCount + (result.matched?.new ?? 0),
    duplicateCount: previous.duplicateCount + (result.matched?.duplicates ?? 0),
    errorCount,
    state: errorCount === 0 ? 'DONE' : 'PARTLY_DONE',
    finishedAt: now.toISOString(),
  };

  if (runId) {
    await updateRecord(client, 'discoveryRun', runId, data);
    return runId;
  }

  return createRecord(client, 'discoveryRun', { name, startedAt: now.toISOString(), ...data });
};
