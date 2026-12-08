// The Sources page: what Knitting knows about each provider, and the owner's decision about it.
import { errorText, formatDate } from 'src/components/discover-model';
import { type Loadable } from 'src/components/discover-view';
import {
  canQuickApprove,
  CATEGORY_LABELS,
  entryStatus,
  groupSources,
  pausedNotice,
  REVIEW_LABELS,
  type ReviewForm,
  reviewedLine,
  SOURCES_TEXT,
} from 'src/components/sources-model';
import {
  Button,
  Callout,
  ErrorMessage,
  ExternalLink,
  FormGrid,
  List,
  ListRow,
  Meta,
  PageHeader,
  pageStyle,
  Section,
  SelectField,
  SkeletonRows,
  Small,
  StatusTag,
  TextAreaField,
  TextField,
} from 'src/components/ui';
import { type RegistryEntry, REVIEW_STATUSES } from 'src/discovery/api';

export type SourcesViewProps = {
  sources: Loadable<RegistryEntry[]>;
  // The source being saved, if any. Buttons wait for it.
  busy?: string;
  failure?: { key: string; message: string };
  editing?: { key: string; form: ReviewForm };
  onRetry: () => void;
  onApprove: (entry: RegistryEntry) => void;
  onSetOn: (entry: RegistryEntry, on: boolean) => void;
  onEdit: (entry: RegistryEntry) => void;
  onChange: (form: ReviewForm) => void;
  onSave: (entry: RegistryEntry) => void;
  onCancel: () => void;
};

const Actions = ({ entry, props }: { entry: RegistryEntry; props: SourcesViewProps }) => {
  const disabled = props.busy !== undefined;

  if (!entry.connector) return null;

  return (
    <>
      {canQuickApprove(entry) && (
        <Button
          variant="accent"
          disabled={disabled}
          onClick={() => props.onApprove(entry)}
          ariaLabel={`I checked the terms today: approve ${entry.name}`}
        >
          I checked the terms today: approve
        </Button>
      )}
      {entry.reviewStatus === 'APPROVED' && (
        <Button
          disabled={disabled}
          onClick={() => props.onSetOn(entry, !entry.isOn)}
          ariaLabel={`Turn ${entry.isOn ? 'off' : 'on'}: ${entry.name}`}
        >
          {entry.isOn ? 'Turn off' : 'Turn on'}
        </Button>
      )}
      <Button disabled={disabled} onClick={() => props.onEdit(entry)} ariaLabel={`Record a decision: ${entry.name}`}>
        Record a decision
      </Button>
    </>
  );
};

const DecisionForm = ({ entry, form, props }: { entry: RegistryEntry; form: ReviewForm; props: SourcesViewProps }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '8px 0' }}>
    <FormGrid>
      <SelectField
        id={`decision-${entry.key}`}
        label="Decision"
        value={form.reviewStatus}
        options={REVIEW_STATUSES.map((value) => ({ value, label: REVIEW_LABELS[value] }))}
        onChange={(reviewStatus) => props.onChange({ ...form, reviewStatus })}
      />
      <TextField
        id={`day-${entry.key}`}
        label="Day you checked"
        placeholder="YYYY-MM-DD"
        value={form.reviewedOn}
        onChange={(reviewedOn) => props.onChange({ ...form, reviewedOn })}
      />
    </FormGrid>
    <TextAreaField
      id={`note-${entry.key}`}
      label="Note"
      description={
        entry.verdict === 'Not allowed' ? 'To approve this one, say why you may use it, such as written permission.' : undefined
      }
      value={form.reviewNote}
      onChange={(reviewNote) => props.onChange({ ...form, reviewNote })}
    />
    <div style={{ display: 'flex', gap: 8 }}>
      <Button variant="accent" disabled={props.busy !== undefined} onClick={() => props.onSave(entry)}>
        Save decision
      </Button>
      <Button onClick={props.onCancel}>Cancel</Button>
    </div>
  </div>
);

const Row = ({ entry, props }: { entry: RegistryEntry; props: SourcesViewProps }) => (
  <ListRow title={entry.name} status={<StatusTag status={entryStatus(entry)} />} action={<Actions entry={entry} props={props} />}>
    <Meta parts={[CATEGORY_LABELS[entry.category], entry.access, `Read as: ${entry.verdict}`]} />
    {entry.condition && <Small>{entry.condition}</Small>}
    <Meta
      parts={[
        entry.termsUrl && (
          <ExternalLink href={entry.termsUrl} label={`Terms of ${entry.name}`}>
            Terms
          </ExternalLink>
        ),
        entry.docsUrl && (
          <ExternalLink href={entry.docsUrl} label={`Documentation of ${entry.name}`}>
            Documentation
          </ExternalLink>
        ),
        entry.website && (
          <ExternalLink href={entry.website} label={`Website of ${entry.name}`}>
            Website
          </ExternalLink>
        ),
      ]}
    />
    {entry.connector && <Small>{`Stores: ${entry.stores}. Rate: ${entry.rateLimit}. Kept ${entry.retention}.`}</Small>}
    {entry.connector && (
      <Meta
        parts={[reviewedLine(entry), entry.lastRunAt && `Last run ${formatDate(entry.lastRunAt)}`]}
      />
    )}
    {entry.reviewNote && <Small>{`Note: ${entry.reviewNote}`}</Small>}
    {entry.lastError && <Small>{`Last error: ${entry.lastError}`}</Small>}
    {props.failure?.key === entry.key && <ErrorMessage message={props.failure.message} />}
    {props.editing?.key === entry.key && <DecisionForm entry={entry} form={props.editing.form} props={props} />}
  </ListRow>
);

export const SourcesView = (props: SourcesViewProps) => {
  const { sources } = props;
  const paused = sources.kind === 'ready' ? pausedNotice(sources.data) : undefined;

  return (
    <div style={pageStyle}>
      <PageHeader title={SOURCES_TEXT.title} subtitle={SOURCES_TEXT.subtitle} />
      {paused && (
        <Callout tone="warning" role="status">
          {paused}
        </Callout>
      )}
      <div>
        <Small>{SOURCES_TEXT.verdictNote}</Small>
        <Small>{SOURCES_TEXT.unaffected}</Small>
        <Small>{SOURCES_TEXT.paid}</Small>
      </div>
      {sources.kind === 'loading' && <SkeletonRows label="Loading sources" />}
      {sources.kind === 'error' && <ErrorMessage message={errorText(sources.message)} onRetry={props.onRetry} />}
      {sources.kind === 'ready' &&
        groupSources(sources.data).map((group) => (
          <Section key={group.title} title={group.title} description={group.description}>
            <List label={group.title}>
              {group.entries.map((entry) => (
                <Row key={entry.key} entry={entry} props={props} />
              ))}
            </List>
          </Section>
        ))}
    </div>
  );
};
