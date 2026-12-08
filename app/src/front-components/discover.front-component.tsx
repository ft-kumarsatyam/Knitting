import { useCallback, useEffect, useMemo, useState } from 'react';
import { CoreApiClient } from 'twenty-client-sdk/core';
import { RestApiClient } from 'twenty-client-sdk/rest';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, enqueueSnackbar, navigate, openSidePanelPage, SidePanelPages } from 'twenty-sdk/front-component';

import {
  buildManualInput,
  buildRunRequest,
  buildSeveralRequest,
  type CsvTable,
  defaultSelection,
  describeImport,
  EMPTY_MANUAL_FORM,
  errorText,
  fetchRuns,
  type ImportSummary,
  isSelectable,
  type ManualErrors,
  type ManualForm,
  mappingProblems,
  newRunForm,
  readCsvFile,
  type RunForm,
  type RunFormErrors,
  runnableSources,
  type RunsPage,
  savedCompany,
  SETUP_KINDS,
  sourceKey,
} from 'src/components/discover-model';
import {
  CsvFileView,
  CsvMappingView,
  DiscoverHome,
  ImportedView,
  type Loadable,
  ManualAddView,
  PREVIEW_PAGE_SIZE,
  PreviewView,
  type RunInfo,
  RunFormView,
} from 'src/components/discover-view';
import { DISCOVER_COMPONENT_ID } from 'src/components/screen-ids';
import {
  createDiscoveryApi,
  type CsvMapping,
  type ImportResult,
  type PreviewResult,
  readCsv,
  type SourceStatus,
  suggestMapping,
} from 'src/discovery/api';

type Step =
  | { kind: 'home' }
  | { kind: 'manual'; form: ManualForm; errors: ManualErrors; error?: string }
  | { kind: 'csv-file'; fileName?: string; text?: string; pasted: string; reading: boolean; error?: string }
  | { kind: 'csv-map'; fileName: string; text: string; table: CsvTable; mapping: CsvMapping; showProblems: boolean; error?: string }
  | { kind: 'run-form'; source?: SourceStatus; several?: SourceStatus[]; setup: boolean; form: RunForm; errors: RunFormErrors; error?: string }
  | {
      kind: 'preview';
      label: string;
      limits?: string;
      preview: PreviewResult;
      run?: RunInfo;
      companyName?: string;
      fileName?: string;
      selected: Set<string>;
      shown: number;
      error?: string;
      back: Step;
    }
  | { kind: 'imported'; summary: ImportSummary; created: ImportResult['created'] };

const snackbar = (message: string, variant: 'success' | 'error') => {
  enqueueSnackbar({ message, variant }).catch(() => undefined);
};

const kindName = (kind: SourceStatus['kind'], sources: SourceStatus[]) =>
  sources.find((source) => source.kind === kind)?.name.split(' · ')[0] ??
  SETUP_KINDS.find((option) => option.value === kind)?.label ??
  kind;

const Discover = () => {
  const api = useMemo(() => createDiscoveryApi(new RestApiClient()), []);
  const client = useMemo(() => new CoreApiClient(), []);
  const [sources, setSources] = useState<Loadable<SourceStatus[]>>({ kind: 'loading' });
  const [runs, setRuns] = useState<Loadable<RunsPage>>({ kind: 'loading' });
  const [moreRuns, setMoreRuns] = useState<{ loading: boolean; error?: string }>({ loading: false });
  const [step, setStep] = useState<Step>({ kind: 'home' });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [returned, setReturned] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [now, setNow] = useState(() => new Date());

  const loadSources = useCallback(() => {
    setSources({ kind: 'loading' });
    api.listSources().then(
      (data) => setSources({ kind: 'ready', data }),
      (reason) => setSources({ kind: 'error', message: errorText(reason) }),
    );
  }, [api]);

  const loadRuns = useCallback(() => {
    setRuns({ kind: 'loading' });
    setMoreRuns({ loading: false });
    fetchRuns(client).then(
      (data) => setRuns({ kind: 'ready', data }),
      (reason) => setRuns({ kind: 'error', message: errorText(reason) }),
    );
  }, [client]);

  const reload = useCallback(() => {
    setNow(new Date());
    loadSources();
    loadRuns();
  }, [loadSources, loadRuns]);

  useEffect(reload, [reload]);

  const knownSources = sources.kind === 'ready' ? sources.data : [];

  const goHome = (message?: string) => {
    setReturned(true);
    setNotice(message);
    setStep({ kind: 'home' });
  };

  const loadMoreRuns = () => {
    if (runs.kind !== 'ready') return;

    setMoreRuns({ loading: true });
    fetchRuns(client, runs.data.endCursor).then(
      (page) => {
        setRuns({ kind: 'ready', data: { ...page, runs: [...runs.data.runs, ...page.runs] } });
        setMoreRuns({ loading: false });
      },
      (reason) => setMoreRuns({ loading: false, error: errorText(reason) }),
    );
  };

  const showPreview = (preview: PreviewResult, extra: Omit<Extract<Step, { kind: 'preview' }>, 'kind' | 'preview' | 'selected' | 'shown'>) =>
    setStep({ kind: 'preview', preview, selected: defaultSelection(preview.rows), shown: PREVIEW_PAGE_SIZE, ...extra });

  const startRun = (current: Extract<Step, { kind: 'run-form' }>) => {
    const request = current.several ? buildSeveralRequest(current.form, current.several) : buildRunRequest(current.form);

    if (!request.ok) {
      setStep({ ...current, errors: request.errors, error: undefined });
      return;
    }

    const label = current.several
      ? `${current.several.length} selected sources`
      : current.source?.handle
      ? current.source.name
      : [kindName(current.form.kind, knownSources), current.form.companyName.trim()].filter(Boolean).join(' · ');

    setBusy(true);
    setStep({ ...current, errors: {}, error: undefined });
    api
      .runSources(request.sources, request.criteria)
      .then(
        (result) =>
          showPreview(result.preview, {
            label,
            limits: current.several ? undefined : knownSources.find((source) => source.kind === current.form.kind)?.limits,
            run: { state: result.state, outcomes: result.sources, refreshed: result.refreshed, closed: result.closed },
            companyName: current.several ? undefined : current.form.companyName.trim() || savedCompany(current.source),
            back: current,
          }),
        (reason) => setStep({ ...current, errors: {}, error: errorText(reason) }),
      )
      .finally(() => {
        setBusy(false);
        // A run records itself and the source's status even when nothing new is found.
        reload();
      });
  };

  const previewManual = (current: Extract<Step, { kind: 'manual' }>) => {
    const built = buildManualInput(current.form);

    if (!built.ok) {
      setStep({ ...current, errors: built.errors, error: undefined });
      return;
    }

    setBusy(true);
    setStep({ ...current, errors: {}, error: undefined });
    api
      .previewManual(built.input)
      .then(
        (preview) => showPreview(preview, { label: 'Added by hand', back: { ...current, errors: {} } }),
        (reason) => setStep({ ...current, errors: {}, error: errorText(reason) }),
      )
      .finally(() => setBusy(false));
  };

  const readFile = (current: Extract<Step, { kind: 'csv-file' }>, file: File | undefined) => {
    if (!file) return;

    setStep({ ...current, reading: true, error: undefined });
    readCsvFile(file).then(
      (text) => setStep({ ...current, fileName: file.name, text, reading: false, error: undefined }),
      // The file read before is dropped, so "Next" cannot import it by mistake.
      (reason) => setStep({ ...current, fileName: undefined, text: undefined, reading: false, error: errorText(reason) }),
    );
  };

  const readTable = (current: Extract<Step, { kind: 'csv-file' }>) => {
    const text = current.pasted.trim() ? current.pasted : current.text;

    if (!text?.trim()) {
      setStep({ ...current, error: 'Choose a file or paste its text.' });
      return;
    }

    try {
      const table = readCsv(text);

      setStep({
        kind: 'csv-map',
        fileName: current.pasted.trim() ? 'pasted text' : (current.fileName ?? 'a CSV file'),
        text,
        table,
        mapping: suggestMapping(table.headers),
        showProblems: false,
      });
    } catch (reason) {
      setStep({ ...current, error: errorText(reason) });
    }
  };

  const previewCsv = (current: Extract<Step, { kind: 'csv-map' }>) => {
    if (mappingProblems(current.mapping).length > 0) {
      setStep({ ...current, showProblems: true });
      return;
    }

    setBusy(true);
    setStep({ ...current, error: undefined });
    api
      .previewCsv({ fileName: current.fileName, text: current.text, mapping: current.mapping })
      .then(
        (preview) =>
          showPreview(preview, {
            label: current.fileName,
            fileName: current.fileName,
            back: current,
          }),
        (reason) => setStep({ ...current, error: errorText(reason) }),
      )
      .finally(() => setBusy(false));
  };

  const importSelected = (current: Extract<Step, { kind: 'preview' }>) => {
    const candidates = current.preview.rows
      .filter((row) => current.selected.has(row.key) && isSelectable(row))
      .map((row) => row.candidate);

    if (candidates.length === 0) return;

    setBusy(true);
    setStep({ ...current, error: undefined });
    api
      .importRows(candidates, { fileName: current.fileName })
      .then(
        (result) => {
          const summary = describeImport(result, current.label);

          snackbar(summary.headline, result.failed.length > 0 ? 'error' : 'success');
          setStep({ kind: 'imported', summary, created: result.created });
          reload();
        },
        (reason) => setStep({ ...current, error: errorText(reason) }),
      )
      .finally(() => setBusy(false));
  };

  const openRecord = (objectNameSingular: string, recordId: string) => {
    openSidePanelPage({ page: SidePanelPages.ViewRecord, objectNameSingular, recordId }).catch(() =>
      navigate(AppPath.RecordShowPage, { objectNameSingular, objectRecordId: recordId }),
    );
  };

  switch (step.kind) {
    case 'manual':
      return (
        <ManualAddView
          form={step.form}
          errors={step.errors}
          busy={busy}
          error={step.error}
          onChange={(form) => setStep({ ...step, form })}
          onPreview={() => previewManual(step)}
          onBack={() => goHome()}
        />
      );
    case 'csv-file':
      return (
        <CsvFileView
          fileName={step.fileName}
          pasted={step.pasted}
          reading={step.reading}
          error={step.error}
          onFile={(file) => readFile(step, file)}
          onPaste={(pasted) => setStep({ ...step, pasted, error: undefined })}
          onContinue={() => readTable(step)}
          onBack={() => goHome()}
        />
      );
    case 'csv-map': {
      return (
        <CsvMappingView
          fileName={step.fileName}
          table={step.table}
          mapping={step.mapping}
          problems={mappingProblems(step.mapping)}
          showProblems={step.showProblems}
          busy={busy}
          error={step.error}
          onChange={(header, field) => setStep({ ...step, mapping: { ...step.mapping, [header]: field } })}
          onPreview={() => previewCsv(step)}
          onBack={() => setStep({ kind: 'csv-file', fileName: step.fileName, text: step.text, pasted: '', reading: false })}
          onHome={() => goHome()}
        />
      );
    }
    case 'run-form':
      return (
        <RunFormView
          form={step.form}
          sourceName={
            step.several
              ? `${step.several.length} sources`
              : step.source?.handle
                ? step.source.name
                : kindName(step.form.kind, knownSources)
          }
          setup={step.setup}
          several={step.several}
          savedCompany={savedCompany(step.source)}
          errors={step.errors}
          busy={busy}
          error={step.error}
          onChange={(form) => setStep({ ...step, form })}
          onPreview={() => startRun(step)}
          onBack={() => goHome()}
        />
      );
    case 'preview':
      return (
        <PreviewView
          now={now}
          sourceLabel={step.label}
          limits={step.limits}
          preview={step.preview}
          run={step.run}
          selected={step.selected}
          shown={step.shown}
          busy={busy}
          error={step.error}
          onToggle={(key, checked) => {
            const selected = new Set(step.selected);

            if (checked) selected.add(key);
            else selected.delete(key);
            setStep({ ...step, selected });
          }}
          onSelectSuggested={() => setStep({ ...step, selected: defaultSelection(step.preview.rows) })}
          onClear={() => setStep({ ...step, selected: new Set() })}
          onShowMore={() => setStep({ ...step, shown: step.shown + PREVIEW_PAGE_SIZE })}
          onImport={() => importSelected(step)}
          onBack={() => setStep(step.back)}
          onHome={() => goHome()}
          onOpenRecord={(record) => openRecord(record.objectNameSingular, record.id)}
          onAddBoard={(kind, handle) =>
            setStep({
              kind: 'run-form',
              setup: true,
              form: { ...newRunForm(), kind, handle, companyName: step.companyName ?? '' },
              errors: {},
            })
          }
        />
      );
    case 'imported':
      return (
        <ImportedView
          summary={step.summary}
          created={step.created}
          onDone={() => goHome(step.summary.headline)}
          onOpenList={(objectNamePlural) => navigate(AppPath.RecordIndexPage, { objectNamePlural })}
        />
      );
    default:
      return (
        <DiscoverHome
          now={now}
          sources={sources}
          runs={runs}
          loadingMoreRuns={moreRuns.loading}
          moreRunsError={moreRuns.error}
          notice={notice}
          takeFocus={returned}
          chosen={chosen}
          onChoose={(key, checked) => {
            const next = new Set(chosen);

            if (checked) next.add(key);
            else next.delete(key);
            setChosen(next);
          }}
          onRunChosen={() => {
            const several = runnableSources(knownSources).filter((source) => chosen.has(sourceKey(source)));

            if (several.length > 0) setStep({ kind: 'run-form', setup: false, several, form: newRunForm(), errors: {} });
          }}
          onSchedule={(source, on) => {
            api
              .setSchedule(source.kind, source.recordId, on)
              .then(() => api.listSources())
              .then(
                (data) => setSources({ kind: 'ready', data }),
                (reason) => snackbar(`Could not change automatic checking: ${errorText(reason)}`, 'error'),
              );
          }}
          onAddByHand={() => setStep({ kind: 'manual', form: EMPTY_MANUAL_FORM, errors: {} })}
          onImportCsv={() => setStep({ kind: 'csv-file', pasted: '', reading: false })}
          onAddSource={() => setStep({ kind: 'run-form', setup: true, form: newRunForm(), errors: {} })}
          onSourceAction={(source, action) => {
            if (action.kind === 'open' && source.recordId) {
              openRecord('discoverySource', source.recordId);
            } else if (action.kind === 'setup') {
              setStep({ kind: 'run-form', setup: true, form: { ...newRunForm(), kind: source.kind }, errors: {} });
            } else {
              setStep({ kind: 'run-form', source, setup: false, form: newRunForm(source), errors: {} });
            }
          }}
          onRetrySources={loadSources}
          onRetryRuns={loadRuns}
          onMoreRuns={loadMoreRuns}
          onOpenRun={(run) => openRecord('discoveryRun', run.id)}
          onOpenAll={(objectNamePlural) => navigate(AppPath.RecordIndexPage, { objectNamePlural })}
        />
      );
  }
};

export default defineFrontComponent({
  universalIdentifier: DISCOVER_COMPONENT_ID,
  name: 'knitting-discover',
  description: 'Manual add, CSV import with column mapping, source runs and the import preview',
  component: Discover,
});
