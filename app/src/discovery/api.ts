// What a front component calls. Nothing here needs Node.
//
//   const api = createDiscoveryApi(new RestApiClient());   // from 'twenty-client-sdk/rest'
//   const preview = await api.previewCsv({ fileName, text, mapping });
//   const result = await api.importRows(preview.rows.filter(ticked).map((row) => row.candidate), { fileName });
//
// Preview and run save nothing new; only importRows creates records. Errors are thrown with
// a message that can be shown as it is.
import { type VerifyResult } from 'src/contacts/verification';
import {
  type Candidate,
  type CsvInput,
  type ImportResult,
  type ManualInput,
  type PreviewResult,
  type RegistryEntry,
  type ReviewInput,
  type RunCriteria,
  type RunResult,
  type SourceKind,
  type SourceRequest,
  type SourceStatus,
} from 'src/discovery/types';

export { SOURCE_CATALOG } from 'src/discovery/catalog';
export { MAX_CSV_CHARACTERS, readCsv, suggestMapping } from 'src/discovery/csv';
export type * from 'src/discovery/types';
export { MAX_SOURCES_PER_RUN, REVIEW_STATUSES } from 'src/discovery/types';
export type { VerifyResult } from 'src/contacts/verification';

export const DISCOVERY_ROUTE_PATH = '/knitting/discovery';
export const IMPORT_CHUNK_SIZE = 500;

export type DiscoveryRequest =
  | { action: 'listSources' }
  | { action: 'listRegistry' }
  | { action: 'recordReview'; input: ReviewInput }
  | { action: 'setSourceOn'; providerKey: string; on: boolean }
  | { action: 'previewManual'; input: ManualInput }
  | { action: 'previewCsv'; input: CsvInput }
  | { action: 'setSchedule'; kind: SourceKind; recordId?: string; on: boolean }
  | { action: 'run'; sources: SourceRequest[]; criteria?: RunCriteria }
  | { action: 'import'; candidates: Candidate[]; fileName?: string; runId?: string }
  | { action: 'verifyEmail'; contactMethodId: string };

export type DiscoveryResponse<TData> = { ok: true; data: TData } | { ok: false; error: string };

export type RestPoster = { post: <TResponse>(path: string, body?: unknown) => Promise<TResponse> };

export const createDiscoveryApi = (rest: RestPoster) => {
  const call = async <TData>(request: DiscoveryRequest): Promise<TData> => {
    const response = await rest.post<DiscoveryResponse<TData>>(`/s${DISCOVERY_ROUTE_PATH}`, request);

    if (!response?.ok) throw new Error(response?.error ?? 'Discovery did not answer.');

    return response.data;
  };

  return {
    listSources: () => call<SourceStatus[]>({ action: 'listSources' }),
    listRegistry: () => call<RegistryEntry[]>({ action: 'listRegistry' }),
    recordReview: (input: ReviewInput) => call<{ recordId: string }>({ action: 'recordReview', input }),
    setSourceOn: (providerKey: string, on: boolean) => call<{ recordId: string }>({ action: 'setSourceOn', providerKey, on }),
    previewManual: (input: ManualInput) => call<PreviewResult>({ action: 'previewManual', input }),
    previewCsv: (input: CsvInput) => call<PreviewResult>({ action: 'previewCsv', input }),
    setSchedule: (kind: SourceKind, recordId: string | undefined, on: boolean) =>
      call<{ recordId: string }>({ action: 'setSchedule', kind, recordId, on }),
    runSources: (sources: SourceRequest[], criteria?: RunCriteria) =>
      call<RunResult>({ action: 'run', sources, criteria }),
    // Large files are sent in parts. Pass the file name for a CSV import so it is listed with the runs.
    importRows: async (candidates: Candidate[], { fileName }: { fileName?: string } = {}): Promise<ImportResult> => {
      const total: ImportResult = {
        created: { companies: 0, people: 0, contactMethods: 0, jobs: 0 },
        signalsAdded: 0,
        skipped: [],
        failed: [],
      };

      for (let start = 0; start < candidates.length; start += IMPORT_CHUNK_SIZE) {
        const part = await call<ImportResult>({
          action: 'import',
          candidates: candidates.slice(start, start + IMPORT_CHUNK_SIZE),
          fileName,
          runId: total.runId,
        });

        total.runId = part.runId;
        total.signalsAdded += part.signalsAdded;
        total.skipped.push(...part.skipped);
        total.failed.push(...part.failed);

        for (const key of Object.keys(total.created) as (keyof ImportResult['created'])[]) {
          total.created[key] += part.created[key];
        }
      }

      return total;
    },
    verifyEmail: (contactMethodId: string) => call<VerifyResult>({ action: 'verifyEmail', contactMethodId }),
  };
};
