// The server side of api.ts.
import { configuredVerifiers } from 'src/contacts/providers';
import { verifyContactMethod } from 'src/contacts/verification';
import { type DiscoveryRequest, type DiscoveryResponse } from 'src/discovery/api';
import { type CrmClient } from 'src/discovery/crm';
import { csvCandidates } from 'src/discovery/csv';
import { type Fetcher } from 'src/discovery/http/fetcher';
import { importCandidates, previewCandidates, recordImportRun } from 'src/discovery/import';
import { manualCandidate } from 'src/discovery/manual';
import { listSources, runSources, setSchedule } from 'src/discovery/run';
import { gatedPay, listRegistry, recordReview, setSourceOn } from 'src/discovery/source-rules';
import { cleanLine } from 'src/discovery/text';

export type RequestDependencies = {
  client: CrmClient;
  fetcher: Fetcher;
  now: () => Date;
  settings: Record<string, string | undefined>;
};

const handle = async (request: DiscoveryRequest, dependencies: RequestDependencies): Promise<unknown> => {
  const { client, fetcher, now, settings } = dependencies;

  switch (request?.action) {
    case 'listSources':
      return listSources(client, now());
    case 'listRegistry':
      return listRegistry(client, now());
    case 'recordReview':
      return recordReview(client, request.input, now());
    case 'setSourceOn':
      return setSourceOn(client, request);
    case 'previewManual':
      return previewCandidates(client, [manualCandidate(request.input, now())]);
    case 'previewCsv':
      return previewCandidates(client, csvCandidates(request.input, now()));
    case 'setSchedule':
      return setSchedule(client, request);
    case 'run':
      return runSources({ client, fetcher, now, settings }, request);
    case 'import': {
      if (!Array.isArray(request.candidates)) throw new Error('Choose at least one row to import.');

      const result = await importCandidates(client, request.candidates, {
        enrichJobs: gatedPay(client, fetcher, now),
      });

      if (request.candidates.some((candidate) => candidate?.origin === 'CSV')) {
        result.runId = await recordImportRun(client, {
          runId: request.runId,
          name: cleanLine(`CSV import: ${request.fileName ?? 'file'}`),
          now: now(),
          result,
          rows: request.candidates.length,
        });
      }

      return result;
    }
    case 'verifyEmail':
      return verifyContactMethod(client, request.contactMethodId, configuredVerifiers(settings), now());
    default:
      throw new Error('Knitting does not know that request.');
  }
};

// An API key has no signed-in person behind it. Refusing it here keeps a limited key, such as
// the sender's, from writing records through this route with the app's wider permissions.
// Single-user limit: the signed-in person's own role is not checked, so any workspace member
// gets the app's permissions here. Settle that before a second person is invited.
export const handleDiscoveryRequest = async (
  event: { userWorkspaceId: string | null; body: unknown },
  dependencies: RequestDependencies,
): Promise<DiscoveryResponse<unknown>> => {
  if (!event.userWorkspaceId) {
    return { ok: false, error: 'Discovery can only be used by a signed-in person, not with an API key.' };
  }

  try {
    return { ok: true, data: await handle(event.body as DiscoveryRequest, dependencies) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message.slice(0, 300) : 'Something went wrong.' };
  }
};
