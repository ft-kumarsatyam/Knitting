import { type ReactNode } from 'react';

import {
  addsLine,
  csvSummary,
  CSV_FIELD_OPTIONS,
  type CsvTable,
  describeSource,
  DISCOVER_TEXT,
  findsJobs,
  EMAIL_ORIGIN_OPTIONS,
  EMPLOYMENT_TYPE_OPTIONS,
  formatDate,
  formatDateTime,
  handleLabel,
  handlePlaceholder,
  hostOf,
  type ImportSummary,
  importButtonLabel,
  isBoard,
  isSelectable,
  KIND_WORD,
  type ManualErrors,
  type ManualForm,
  matchStatus,
  needsHandle,
  OUTCOME_STATUS,
  outcomeLine,
  POSTED_WITHIN_OPTIONS,
  refreshLine,
  REMOTE_POLICY_OPTIONS,
  RUN_STATE,
  runCounts,
  type RunForm,
  type RunFormErrors,
  runMessageLines,
  type RunRecord,
  type RunsPage,
  runnableSources,
  runStatus,
  sampleValue,
  SETUP_KINDS,
  type SourceAction,
  sourceKey,
  summaryLine,
} from 'src/components/discover-model';
import {
  Button,
  Callout,
  Checkbox,
  color,
  ErrorMessage,
  ExternalLink,
  Field,
  FieldGroup,
  Footer,
  FormGrid,
  List,
  ListRow,
  Meta,
  MOD_ENTER_HINT,
  Note,
  onModEnter,
  OneLine,
  PageHeader,
  pageStyle,
  ReadOnlyField,
  Section,
  SelectField,
  SelectInput,
  SkeletonRows,
  Small,
  StatusTag,
  TextAreaField,
  TextButton,
  TextField,
} from 'src/components/ui';
import {
  type BoardKind,
  type CsvField,
  type CsvMapping,
  MAX_SOURCES_PER_RUN,
  type PreviewResult,
  type PreviewRow,
  type RecordRef,
  type RunState,
  type SourceKind,
  type SourceOutcome,
  type SourceStatus,
} from 'src/discovery/api';

export type Loadable<TData> = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: TData };

// ---- Shared frame for the steps after the home view

const StepFrame = ({
  title,
  subtitle,
  onBack,
  onHome = onBack,
  children,
  onModEnterAction,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  // The breadcrumb goes to Discover, which is further than "Back" on a later step.
  onHome?: () => void;
  children: ReactNode;
  onModEnterAction?: () => void;
}) => (
  <div style={pageStyle} onKeyDown={onModEnterAction ? onModEnter(onModEnterAction) : undefined}>
    <nav aria-label="Breadcrumb" style={{ fontSize: 12, color: color.tertiary }}>
      <TextButton onClick={onHome} ariaLabel="Back to Discover">
        Discover
      </TextButton>
      <span aria-hidden="true">{' / '}</span>
      <span>{title}</span>
    </nav>
    <PageHeader title={title} subtitle={subtitle ?? ''} takeFocus />
    {children}
  </div>
);

const Busy = ({ text }: { text: string }) => (
  <p role="status" style={{ margin: 0, color: color.secondary }}>
    <span aria-hidden="true">{'↻ '}</span>
    {text}
  </p>
);

// ---- Home

export type DiscoverHomeProps = {
  now: Date;
  sources: Loadable<SourceStatus[]>;
  runs: Loadable<RunsPage>;
  loadingMoreRuns?: boolean;
  moreRunsError?: string;
  notice?: string;
  // Set when coming back from a step, whose focused control is gone.
  takeFocus?: boolean;
  // Sources ticked to run together.
  chosen?: ReadonlySet<string>;
  onChoose?: (key: string, checked: boolean) => void;
  onRunChosen?: () => void;
  onSchedule?: (source: SourceStatus, on: boolean) => void;
  onAddByHand: () => void;
  onImportCsv: () => void;
  onAddSource: () => void;
  onSourceAction: (source: SourceStatus, action: SourceAction) => void;
  onRetrySources: () => void;
  onRetryRuns: () => void;
  onMoreRuns: () => void;
  onOpenRun: (run: RunRecord) => void;
  onOpenAll: (objectNamePlural: 'discoverySources' | 'discoveryRuns') => void;
};

const SourceRows = ({ props, sources }: { props: DiscoverHomeProps; sources: SourceStatus[] }) => (
  <List label="Sources">
    {sources.map((source) => {
      const model = describeSource(source, props.now);
      const choosable = props.onChoose && runnableSources([source]).length > 0;

      return (
        <ListRow
          key={model.key}
          title={
            choosable ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <Checkbox
                  id={`source-${model.key}`}
                  label={`Include ${model.title} in a run`}
                  checked={props.chosen?.has(model.key) ?? false}
                  onChange={(checked) => props.onChoose!(model.key, checked)}
                  hideLabel
                />
                <span>{model.title}</span>
              </span>
            ) : (
              model.title
            )
          }
          status={<StatusTag status={model.status} />}
          action={
            model.action && (
              <Button
                onClick={() => props.onSourceAction(source, model.action!)}
                ariaLabel={`${model.action.label}: ${model.title}`}
              >
                {model.action.label}
              </Button>
            )
          }
        >
          <Meta parts={[`Finds ${model.finds.toLowerCase()}`, model.handle && model.handle !== model.title ? model.handle : undefined, model.lastRun && `Last run ${model.lastRun}`]} />
          <Small>{model.limits}</Small>
          {props.onSchedule && (runnableSources([source]).length > 0 || (source.blocked && source.scheduled)) && (
            <Checkbox
              id={`schedule-${model.key}`}
              label={`${DISCOVER_TEXT.scheduleLabel}: ${model.title}`}
              checked={source.scheduled ?? false}
              onChange={(on) => props.onSchedule!(source, on)}
            />
          )}
          {model.lastLine && (
            <p style={{ margin: 0, fontSize: 12, lineHeight: '18px', color: model.status.tone === 'red' ? color.text : color.secondary }}>
              {model.lastLine}
            </p>
          )}
        </ListRow>
      );
    })}
  </List>
);

const RunRow = ({ run, onOpen }: { run: RunRecord; onOpen: () => void }) => {
  const lines = runMessageLines(run);
  const name = run.name || 'Run';

  return (
    <ListRow
      title={
        <TextButton onClick={onOpen} ariaLabel={`Open run ${name}`}>
          {name}
        </TextButton>
      }
      status={<StatusTag status={runStatus(run)} />}
    >
      <Meta parts={[formatDateTime(run.startedAt) ? `Started ${formatDateTime(run.startedAt)}` : undefined, ...runCounts(run)]} />
      {run.criteria && <OneLine text={`Criteria: ${run.criteria}`} />}
      {lines.length > 0 && (
        <details style={{ fontSize: 12, color: color.secondary }}>
          <summary style={{ cursor: 'pointer', color: color.tertiary }}>What happened</summary>
          <ul style={{ margin: '4px 0 0', paddingLeft: 16 }}>
            {lines.map((line, at) => (
              <li key={at}>{line}</li>
            ))}
          </ul>
        </details>
      )}
    </ListRow>
  );
};

export const DiscoverHome = (props: DiscoverHomeProps) => {
  const { sources, runs } = props;
  const chosen =
    sources.kind === 'ready' ? runnableSources(sources.data).filter((source) => props.chosen?.has(sourceKey(source))).length : 0;

  return (
    <div style={pageStyle}>
      <PageHeader title={DISCOVER_TEXT.title} subtitle={DISCOVER_TEXT.subtitle} takeFocus={props.takeFocus} />

      {props.notice && <Callout role="status" title={props.notice} />}

      <Section
        title="Add companies, people and jobs"
        description="Paste a link and type the details, import a file, or add a public job board or careers page."
        actions={
          <>
            <Button onClick={props.onAddByHand}>Add by hand</Button>
            <Button onClick={props.onImportCsv}>Import a CSV file</Button>
            <Button onClick={props.onAddSource}>Add a job board or careers page</Button>
          </>
        }
      />

      <Section
        title="Sources"
        description="Public feeds and job boards Knitting can read. LinkedIn, Crunchbase and ycombinator.com pages are never fetched; the Y Combinator list comes from an unofficial copy."
        actions={
          sources.kind === 'ready' ? (
            <>
              {props.onRunChosen && (
                <Button onClick={props.onRunChosen} disabled={chosen === 0 || chosen > MAX_SOURCES_PER_RUN}>
                  {chosen === 0 ? 'Run selected sources' : `Run ${chosen} selected ${chosen === 1 ? 'source' : 'sources'}`}
                </Button>
              )}
              <Button onClick={() => props.onOpenAll('discoverySources')}>Open all sources</Button>
              {chosen > MAX_SOURCES_PER_RUN && <Small>{`Run at most ${MAX_SOURCES_PER_RUN} sources at a time.`}</Small>}
            </>
          ) : undefined
        }
      >
        {sources.kind === 'loading' && <SkeletonRows rows={4} label="Loading sources" />}
        {sources.kind === 'error' && <ErrorMessage message={`Could not load discovery: ${sources.message}`} onRetry={props.onRetrySources} />}
        {sources.kind === 'ready' && props.onSchedule && <Small>{DISCOVER_TEXT.scheduleNote}</Small>}
        {sources.kind === 'ready' && <SourceRows props={props} sources={sources.data} />}
      </Section>

      <Section
        title="Runs"
        description="Every source run and CSV import, newest first."
        actions={
          runs.kind === 'ready' && runs.data.runs.length > 0 ? (
            <>
              {runs.data.hasMore && (
                <Button onClick={props.onMoreRuns} disabled={props.loadingMoreRuns}>
                  {props.loadingMoreRuns ? 'Loading…' : 'Show more'}
                </Button>
              )}
              <Button onClick={() => props.onOpenAll('discoveryRuns')}>Open all runs</Button>
            </>
          ) : undefined
        }
      >
        {runs.kind === 'loading' && <SkeletonRows rows={3} label="Loading runs" />}
        {runs.kind === 'error' && <ErrorMessage message={`Could not load runs: ${runs.message}`} onRetry={props.onRetryRuns} />}
        {runs.kind === 'ready' && runs.data.runs.length === 0 && <Note>{DISCOVER_TEXT.noRuns}</Note>}
        {runs.kind === 'ready' && runs.data.runs.length > 0 && (
          <List label="Runs">
            {runs.data.runs.map((run) => (
              <RunRow key={run.id} run={run} onOpen={() => props.onOpenRun(run)} />
            ))}
          </List>
        )}
        {props.moreRunsError && <ErrorMessage message={`Could not load more runs: ${props.moreRunsError}`} onRetry={props.onMoreRuns} />}
      </Section>
    </div>
  );
};

// ---- New run

export type RunFormViewProps = {
  form: RunForm;
  sourceName: string;
  setup: boolean;
  // Set for one run over several saved sources: their boards and companies are already known.
  several?: SourceStatus[];
  savedCompany?: string;
  errors: RunFormErrors;
  busy: boolean;
  error?: string;
  onChange: (form: RunForm) => void;
  onPreview: () => void;
  onBack: () => void;
};

export const RunFormView = ({ form, sourceName, setup, several, savedCompany, errors, busy, error, onChange, onPreview, onBack }: RunFormViewProps) => {
  const set = <TKey extends keyof RunForm>(key: TKey, value: RunForm[TKey]) => onChange({ ...form, [key]: value });
  const jobs = several ? several.some((source) => findsJobs(source.kind)) : findsJobs(form.kind);
  const title = setup ? 'Add a source' : `New run · ${sourceName}`;

  return (
    <StepFrame title={title} subtitle={DISCOVER_TEXT.runNote} onBack={onBack} onModEnterAction={busy ? undefined : onPreview}>
      {error && <ErrorMessage message={`Could not run ${sourceName}: ${error} Your choices are kept.`} />}

      {several && (
        <Section title="Sources">
          <List label="Sources to run">
            {several.map((source) => (
              <ListRow key={sourceKey(source)} title={source.name} />
            ))}
          </List>
        </Section>
      )}

      {needsHandle(form.kind) && !several && (
        <Section title="Source">
          <FormGrid>
            {setup && (
              <SelectField id="run-kind" label="Kind" value={form.kind} options={SETUP_KINDS} onChange={(kind) => set('kind', kind)} />
            )}
            {form.saved ? (
              <ReadOnlyField id="run-handle" label={handleLabel(form.kind)} value={form.handle} />
            ) : (
              <TextField
                id="run-handle"
                label={handleLabel(form.kind)}
                value={form.handle}
                onChange={(value) => set('handle', value)}
                placeholder={handlePlaceholder(form.kind)}
                type={form.kind === 'CAREERS_PAGE' ? 'url' : 'text'}
                error={errors.handle}
                autoFocus
              />
            )}
            {form.companyId ? (
              <ReadOnlyField id="run-company" label="Company" value={savedCompany ?? 'Linked in Knitting'} />
            ) : (
              <TextField
                id="run-company"
                label="Company"
                description={
                  form.kind === 'HUNTER'
                    ? 'Optional. Left empty, Hunter’s name for the company is used.'
                    : 'The company whose jobs these are. A company already in Knitting with this name is matched in the preview.'
                }
                value={form.companyName}
                onChange={(value) => set('companyName', value)}
                placeholder="Northwind Labs"
                error={errors.companyName}
              />
            )}
          </FormGrid>
          {form.kind === 'CAREERS_PAGE' && (
            <Small>Public pages only. Knitting follows robots.txt, does not log in and does not run JavaScript.</Small>
          )}
          {form.kind === 'HUNTER' && (
            <Small>Each search uses one of your Hunter credits. Up to 10 people. Addresses are saved as Unverified.</Small>
          )}
        </Section>
      )}

      <Section title="What to keep">
        {form.kind === 'YC_DIRECTORY' && !several && (
          <>
            <FormGrid>
              <TextField
                id="run-yc-min"
                label="Smallest team"
                value={form.ycMinSize}
                onChange={(value) => set('ycMinSize', value)}
                type="number"
                inputMode="numeric"
                error={errors.ycMinSize}
              />
              <TextField
                id="run-yc-max"
                label="Largest team"
                value={form.ycMaxSize}
                onChange={(value) => set('ycMaxSize', value)}
                type="number"
                inputMode="numeric"
              />
              <TextField
                id="run-yc-country"
                label="Country"
                description="As the directory writes it. Leave empty for any country."
                value={form.ycCountry}
                onChange={(value) => set('ycCountry', value)}
              />
            </FormGrid>
            <FieldGroup legend="Only companies the directory marks as">
              <Checkbox id="run-yc-remote" label="Remote" checked={form.ycRemoteOnly} onChange={(value) => set('ycRemoteOnly', value)} />
              <Checkbox id="run-yc-hiring" label="Hiring" checked={form.ycHiringOnly} onChange={(value) => set('ycHiringOnly', value)} />
            </FieldGroup>
          </>
        )}
        <FormGrid>
          {jobs && (
            <TextField
              id="run-roles"
              label="Roles"
              description="Job titles to keep, separated by commas. Leave empty to keep every job."
              value={form.roles}
              onChange={(value) => set('roles', value)}
              placeholder="Backend engineer, Platform engineer"
              autoFocus={form.saved}
            />
          )}
          {(several || (form.kind !== 'YC_DIRECTORY' && form.kind !== 'HUNTER')) && (
            <SelectField
              id="run-posted"
              label="Posted within"
              description="Results without a date are kept."
              value={form.postedWithin}
              options={POSTED_WITHIN_OPTIONS}
              onChange={(value) => set('postedWithin', value)}
            />
          )}
          <TextField
            id="run-limit"
            label="At most"
            description="New results are listed first."
            value={form.limit}
            onChange={(value) => set('limit', value)}
            type="number"
            inputMode="numeric"
            error={errors.limit}
            autoFocus={!jobs}
          />
        </FormGrid>
        {jobs && (
          <>
            <FieldGroup legend="Places (jobs whose location is not stated are kept)">
              <Checkbox id="run-india" label="India" checked={form.india} onChange={(value) => set('india', value)} />
              <Checkbox
                id="run-remote-anywhere"
                label="Worldwide remote"
                checked={form.worldwideRemote}
                onChange={(value) => set('worldwideRemote', value)}
              />
            </FieldGroup>
            <div style={{ maxWidth: 440 }}>
              <TextField
                id="run-places"
                label="Other places"
                description="Countries or cities, separated by commas."
                value={form.otherPlaces}
                onChange={(value) => set('otherPlaces', value)}
                placeholder="Germany, Singapore"
              />
            </div>
            <FieldGroup legend="Work arrangement (jobs that do not state it are kept)">
              <Checkbox id="run-work-remote" label="Remote" checked={form.remote} onChange={(value) => set('remote', value)} />
              <Checkbox id="run-work-hybrid" label="Hybrid" checked={form.hybrid} onChange={(value) => set('hybrid', value)} />
              <Checkbox id="run-work-onsite" label="Onsite" checked={form.onsite} onChange={(value) => set('onsite', value)} />
            </FieldGroup>
          </>
        )}
        {!jobs && form.kind !== 'YC_DIRECTORY' && form.kind !== 'HUNTER' && (
          <Small>Funding feeds list companies, not jobs, so only the date and the number of results apply.</Small>
        )}
      </Section>

      {busy && <Busy text={`Asking ${sourceName}. This can take up to a minute.`} />}

      <Footer note={`Shortcut: ${MOD_ENTER_HINT}`}>
        <Button onClick={onBack} disabled={busy}>
          Cancel
        </Button>
        <Button variant="accent" onClick={onPreview} disabled={busy}>
          {busy ? 'Running…' : 'Preview results'}
        </Button>
      </Footer>
    </StepFrame>
  );
};

// ---- Manual add

export type ManualAddViewProps = {
  form: ManualForm;
  errors: ManualErrors;
  busy: boolean;
  error?: string;
  onChange: (form: ManualForm) => void;
  onPreview: () => void;
  onBack: () => void;
};

type ManualTextKey = Exclude<keyof ManualForm, 'emailOrigin' | 'remotePolicy' | 'employmentType'>;

export const ManualAddView = ({ form, errors, busy, error, onChange, onPreview, onBack }: ManualAddViewProps) => {
  const set = <TKey extends keyof ManualForm>(key: TKey, value: ManualForm[TKey]) => onChange({ ...form, [key]: value });
  const text = (
    key: ManualTextKey,
    label: string,
    extra: { placeholder?: string; description?: string; type?: 'url' | 'email'; autoFocus?: boolean } = {},
  ) => (
    <TextField
      id={`manual-${key}`}
      label={label}
      value={form[key]}
      onChange={(value) => set(key, value)}
      error={errors[key as keyof ManualErrors]}
      {...extra}
    />
  );

  return (
    <StepFrame title="Add by hand" subtitle={DISCOVER_TEXT.previewNote} onBack={onBack} onModEnterAction={busy ? undefined : onPreview}>
      {error && <ErrorMessage message={`Could not preview: ${error} What you typed is kept.`} />}
      {errors.form && (
        <p role="alert" style={{ margin: 0, color: color.danger }}>
          <span aria-hidden="true">{'✕ '}</span>
          {errors.form}
        </p>
      )}

      <Section title="Where you found it" description={DISCOVER_TEXT.manualNote}>
        <FormGrid>
          {text('link', 'Link', { placeholder: 'https://northwind.example/careers/backend-engineer', type: 'url', autoFocus: true })}
          {text('note', 'Note (optional)', { placeholder: 'Mentioned in a funding announcement' })}
        </FormGrid>
      </Section>

      <Section title="Company">
        <FormGrid>
          {text('companyName', 'Company name', { placeholder: 'Northwind Labs' })}
          {text('companyWebsite', 'Website', { placeholder: 'https://northwind.example', type: 'url' })}
          {text('careersUrl', 'Careers page', { placeholder: 'https://northwind.example/careers', type: 'url' })}
        </FormGrid>
      </Section>

      <Section title="Person">
        <FormGrid>
          {text('firstName', 'First name', { placeholder: 'Asha' })}
          {text('lastName', 'Last name', { placeholder: 'Rao' })}
          {text('title', 'Position', { placeholder: 'Engineering Manager' })}
          {text('email', 'Email address', { placeholder: 'asha@northwind.example', type: 'email' })}
          <SelectField
            id="manual-emailOrigin"
            label="Where the address came from"
            description={
              form.emailOrigin === 'guess'
                ? DISCOVER_TEXT.guessNote
                : form.emailOrigin === 'unstated'
                  ? DISCOVER_TEXT.unstatedNote
                  : 'Saved as Unverified until it is checked.'
            }
            value={form.emailOrigin}
            options={EMAIL_ORIGIN_OPTIONS}
            onChange={(value) => set('emailOrigin', value)}
          />
        </FormGrid>
        <TextAreaField
          id="manual-relevance"
          label="Why this person (optional)"
          value={form.relevance}
          onChange={(value) => set('relevance', value)}
          placeholder="Leads the platform team that is hiring"
          rows={2}
        />
      </Section>

      <Section title="Job">
        <FormGrid>
          {text('jobTitle', 'Job title', { placeholder: 'Backend Engineer' })}
          {text('location', 'Location', { placeholder: 'Bengaluru' })}
          <SelectField
            id="manual-remotePolicy"
            label="Work arrangement"
            value={form.remotePolicy}
            options={REMOTE_POLICY_OPTIONS}
            onChange={(value) => set('remotePolicy', value)}
          />
          <SelectField
            id="manual-employmentType"
            label="Employment type"
            value={form.employmentType}
            options={EMPLOYMENT_TYPE_OPTIONS}
            onChange={(value) => set('employmentType', value)}
          />
          {text('salaryRange', 'Published salary range', { description: 'Only if the posting states it.' })}
        </FormGrid>
      </Section>

      {busy && <Busy text="Checking what is already in Knitting." />}

      <Footer note={`Shortcut: ${MOD_ENTER_HINT}`}>
        <Button onClick={onBack} disabled={busy}>
          Cancel
        </Button>
        <Button variant="accent" onClick={onPreview} disabled={busy}>
          {busy ? 'Checking…' : 'Preview'}
        </Button>
      </Footer>
    </StepFrame>
  );
};

// ---- CSV: file

export type CsvFileViewProps = {
  fileName?: string;
  pasted: string;
  reading: boolean;
  error?: string;
  onFile: (file: File | undefined) => void;
  onPaste: (text: string) => void;
  onContinue: () => void;
  onBack: () => void;
};

export const CsvFileView = ({ fileName, pasted, reading, error, onFile, onPaste, onContinue, onBack }: CsvFileViewProps) => (
  <StepFrame title="Import a CSV file" subtitle={DISCOVER_TEXT.previewNote} onBack={onBack} onModEnterAction={reading ? undefined : onContinue}>
    {error && (
      <p role="alert" style={{ margin: 0, color: color.danger }}>
        <span aria-hidden="true">{'✕ '}</span>
        {error}
      </p>
    )}
    <Section title="Step 1 of 3 · Choose the file" description="Up to 2 MB and 5,000 rows. LinkedIn’s own Connections export works as it is.">
      <Field id="csv-file" label="CSV file" description={reading ? 'Reading the file…' : fileName ? `Chosen: ${fileName}` : 'Comma, semicolon or tab separated.'}>
        <input
          id="csv-file"
          type="file"
          accept=".csv,text/csv,text/plain"
          aria-describedby="csv-file-description"
          onChange={(event) => onFile(event.target.files?.[0])}
          style={{ font: 'inherit', color: color.secondary, minHeight: 32 }}
        />
      </Field>
      <TextAreaField
        id="csv-paste"
        label="Or paste the file’s text"
        description="Use this if the file picker does not open."
        value={pasted}
        onChange={onPaste}
        rows={6}
        monospace
        placeholder={'Company,Website,First Name,Last Name,Email\nNorthwind Labs,https://northwind.example,Asha,Rao,asha@northwind.example'}
      />
      <Small>{DISCOVER_TEXT.csvNote}</Small>
    </Section>
    <Footer note={`Shortcut: ${MOD_ENTER_HINT}`}>
      <Button onClick={onBack}>Cancel</Button>
      <Button variant="accent" onClick={onContinue} disabled={reading}>
        Next: match columns
      </Button>
    </Footer>
  </StepFrame>
);

// ---- CSV: column mapping

export type CsvMappingViewProps = {
  fileName: string;
  table: CsvTable;
  mapping: CsvMapping;
  problems: string[];
  showProblems: boolean;
  busy: boolean;
  error?: string;
  onChange: (header: string, field: CsvField) => void;
  onPreview: () => void;
  onBack: () => void;
  onHome?: () => void;
};

export const CsvMappingView = ({ fileName, table, mapping, problems, showProblems, busy, error, onChange, onPreview, onBack, onHome }: CsvMappingViewProps) => (
  <StepFrame title="Import a CSV file" subtitle={DISCOVER_TEXT.previewNote} onBack={onBack} onHome={onHome} onModEnterAction={busy ? undefined : onPreview}>
    {error && <ErrorMessage message={`Could not preview the file: ${error} Your column choices are kept.`} />}
    <Section title="Step 2 of 3 · Match the columns" description={csvSummary(table, fileName)}>
      {table.linkedInExport && (
        <Callout title="This looks like a LinkedIn connections export.">
          Profile links are stored as the source and never opened.
        </Callout>
      )}
      <List label="Columns">
        {table.headers.map((header, at) => {
          const sample = sampleValue(table, header);

          return (
            <ListRow
              key={header}
              title={header}
              action={
                <div style={{ width: 240, maxWidth: '100%' }}>
                  <SelectInput
                    id={`csv-map-${at}`}
                    value={mapping[header] ?? 'skip'}
                    options={CSV_FIELD_OPTIONS}
                    onChange={(field) => onChange(header, field)}
                    ariaLabel={`Knitting field for column ${header}`}
                  />
                </div>
              }
            >
              <Meta parts={[sample ? `First value: ${sample}` : 'Empty in every row']} />
            </ListRow>
          );
        })}
      </List>
      {showProblems && problems.length > 0 && (
        <ul role="alert" style={{ margin: 0, paddingLeft: 16, color: color.danger }}>
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      <Small>{DISCOVER_TEXT.csvNote}</Small>
    </Section>
    {busy && <Busy text="Checking every row against what is already in Knitting." />}
    <Footer note={`Shortcut: ${MOD_ENTER_HINT}`}>
      <Button onClick={onBack} disabled={busy}>
        Back
      </Button>
      <Button variant="accent" onClick={onPreview} disabled={busy}>
        {busy ? 'Checking…' : 'Preview import'}
      </Button>
    </Footer>
  </StepFrame>
);

// ---- Preview (deduplication and import preview)

export const PREVIEW_PAGE_SIZE = 200;

export type RunInfo = { state: Exclude<RunState, 'RUNNING'>; outcomes: SourceOutcome[]; refreshed: number; closed: number };

export type PreviewViewProps = {
  now: Date;
  sourceLabel: string;
  step?: string;
  limits?: string;
  preview: PreviewResult;
  run?: RunInfo;
  selected: Set<string>;
  shown: number;
  busy: boolean;
  error?: string;
  onToggle: (key: string, checked: boolean) => void;
  onSelectSuggested: () => void;
  onClear: () => void;
  onShowMore: () => void;
  onImport: () => void;
  onBack: () => void;
  onHome?: () => void;
  onOpenRecord: (record: RecordRef) => void;
  onAddBoard?: (kind: BoardKind, handle: string) => void;
};

const BOARD_NAME: Record<BoardKind, string> = {
  GREENHOUSE: 'Greenhouse',
  LEVER: 'Lever',
  ASHBY: 'Ashby',
  RECRUITEE: 'Recruitee',
  WORKABLE: 'Workable',
  SMARTRECRUITERS: 'SmartRecruiters',
};

const PreviewRowView = ({ row, checked, props }: { row: PreviewRow; checked: boolean; props: PreviewViewProps }) => {
  const selectable = isSelectable(row);
  const source = row.candidate.provenance.sourceUrl;
  const retrieved = formatDate(row.candidate.provenance.retrievedAt);
  const id = `preview-${row.key}`;

  return (
    <ListRow
      selected={checked}
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <Checkbox
            id={id}
            label={selectable ? `Import ${row.label}` : `${row.label} cannot be selected`}
            checked={checked}
            disabled={!selectable || props.busy}
            onChange={(value) => props.onToggle(row.key, value)}
            hideLabel
          />
          <span>{row.label}</span>
        </span>
      }
      status={<StatusTag status={matchStatus(row)} />}
      action={
        row.matched && row.match !== 'NEW' ? (
          <Button small onClick={() => props.onOpenRecord(row.matched!)} ariaLabel={`Open ${row.matched.label} in Knitting`}>
            Open match
          </Button>
        ) : undefined
      }
    >
      <div style={{ paddingLeft: 24 }}>
        <Meta
          parts={[
            KIND_WORD[row.kind],
            addsLine(row),
            source && hostOf(source) ? <ExternalLink href={source} label={`Source: ${hostOf(source)}`}>{hostOf(source)}</ExternalLink> : 'No link',
            retrieved && `Retrieved ${retrieved}`,
          ]}
        />
        {row.candidate.provenance.evidence && <OneLine text={row.candidate.provenance.evidence} />}
        {row.notes.length > 0 && (
          <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, lineHeight: '18px', color: color.secondary }}>
            {row.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </div>
    </ListRow>
  );
};

export const PreviewView = (props: PreviewViewProps) => {
  const { preview, run, selected } = props;
  const rows = preview.rows.slice(0, props.shown);
  const count = preview.rows.filter((row) => selected.has(row.key)).length;
  const selectableCount = preview.rows.filter(isSelectable).length;

  return (
    <StepFrame title={`Preview · ${props.sourceLabel.charAt(0).toUpperCase()}${props.sourceLabel.slice(1)}`} subtitle={run ? DISCOVER_TEXT.runDoneNote : DISCOVER_TEXT.previewNote} onBack={props.onBack} onHome={props.onHome}>
      {run && (
        <Section title="This run" description={refreshLine(run.refreshed, run.closed)}>
          <div>
            <StatusTag status={RUN_STATE[run.state]} />
          </div>
          <List label="Sources in this run">
            {run.outcomes.map((outcome, at) => (
              <ListRow key={`${outcome.kind}-${outcome.handle}-${at}`} title={outcome.label} status={<StatusTag status={OUTCOME_STATUS[outcome.status]} />}>
                <p style={{ margin: 0, fontSize: 12, lineHeight: '18px', color: color.secondary }}>{outcomeLine(outcome, props.now)}</p>
                {outcome.suggestions && outcome.suggestions.length > 0 && props.onAddBoard && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                    {outcome.suggestions.map((suggestion) => (
                      <Button key={`${suggestion.kind}:${suggestion.handle}`} small onClick={() => props.onAddBoard!(suggestion.kind, suggestion.handle)}>
                        {`Add ${BOARD_NAME[suggestion.kind]} board ${suggestion.handle}`}
                      </Button>
                    ))}
                  </div>
                )}
              </ListRow>
            ))}
          </List>
        </Section>
      )}

      <Section title={props.step ?? 'What would be imported'} description={summaryLine(preview.summary)}>
        {(props.limits || preview.notices.length > 0) && (
          <Callout>
            {props.limits && <p style={{ margin: 0 }}>{`${props.sourceLabel}: ${props.limits}`}</p>}
            {preview.notices.map((notice) => (
              <p key={notice} style={{ margin: 0 }}>
                {notice}
              </p>
            ))}
          </Callout>
        )}

        {preview.rows.length === 0 ? (
          <Note>
            {run?.state === 'FAILED'
              ? 'Nothing to preview: the run failed. The reason is above.'
              : run
                ? 'Nothing matched. Try fewer filters or another source.'
                : 'Nothing to import.'}
          </Note>
        ) : (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <span role="status" style={{ color: color.secondary }}>{`${count} of ${preview.rows.length} selected`}</span>
              <Button small onClick={props.onSelectSuggested} disabled={props.busy || selectableCount === 0}>
                Select suggested
              </Button>
              <Button small onClick={props.onClear} disabled={props.busy || count === 0}>
                Clear selection
              </Button>
            </div>
            <List label="Preview rows">
              {rows.map((row) => (
                <PreviewRowView key={row.key} row={row} checked={selected.has(row.key)} props={props} />
              ))}
            </List>
            {preview.rows.length > rows.length && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <Small>{`Showing ${rows.length} of ${preview.rows.length}. Rows not shown keep their selection.`}</Small>
                <Button small onClick={props.onShowMore}>
                  {`Show ${Math.min(PREVIEW_PAGE_SIZE, preview.rows.length - rows.length)} more`}
                </Button>
              </div>
            )}
          </>
        )}
      </Section>

      {props.error && <ErrorMessage message={`Could not import: ${props.error} Your selection is kept.`} />}
      {props.busy && <Busy text="Importing. Large files are sent in parts." />}

      <Footer note={count === 0 && preview.rows.length > 0 ? 'Select at least one row to import.' : undefined}>
        <Button onClick={props.onBack} disabled={props.busy}>
          Back
        </Button>
        {preview.rows.length > 0 && (
          <Button variant="accent" onClick={props.onImport} disabled={props.busy || count === 0}>
            {props.busy ? 'Importing…' : importButtonLabel(count)}
          </Button>
        )}
      </Footer>
    </StepFrame>
  );
};

// ---- Import result

const rowName = (key: string) => {
  const csv = /^csv:(\d+)$/.exec(key);

  if (csv) return `Row ${csv[1]}`;
  if (key.startsWith('manual:')) return 'The entry';

  return key;
};

export type ImportedViewProps = {
  summary: ImportSummary;
  created: { companies: number; people: number; jobs: number; contactMethods: number };
  onDone: () => void;
  onOpenList: (objectNamePlural: string) => void;
};

export const ImportedView = ({ summary, created, onDone, onOpenList }: ImportedViewProps) => (
  <StepFrame title="Import finished" onBack={onDone}>
    <Callout role="status" title={summary.headline}>
      {summary.created}
    </Callout>

    {summary.failed.length > 0 && (
      <Section title={`Not saved · ${summary.failed.length}`} description="The CRM refused these. Nothing else was changed for them.">
        <List label="Not saved">
          {summary.failed.map((failure) => (
            <ListRow key={`${failure.key}-${failure.message}`} title={rowName(failure.key)}>
              <OneLine text={failure.message} />
            </ListRow>
          ))}
        </List>
      </Section>
    )}

    {summary.skipped.length > 0 && (
      <details>
        <summary style={{ cursor: 'pointer', color: color.secondary }}>{`Skipped · ${summary.skipped.length} (already in Knitting or nothing new)`}</summary>
        <List label="Skipped">
          {summary.skipped.map((skip) => (
            <ListRow key={skip.key} title={rowName(skip.key)}>
              <OneLine text={skip.reason} />
            </ListRow>
          ))}
        </List>
      </details>
    )}

    <Footer>
      {created.companies > 0 && <Button onClick={() => onOpenList('companies')}>Open companies</Button>}
      {created.people > 0 && <Button onClick={() => onOpenList('people')}>Open people</Button>}
      {created.jobs > 0 && <Button onClick={() => onOpenList('jobOpenings')}>Open jobs</Button>}
      <Button variant="accent" onClick={onDone}>
        Back to Discover
      </Button>
    </Footer>
  </StepFrame>
);

