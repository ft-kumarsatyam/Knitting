// Before anything goes to Claude: the facts it would get, each removable, and the evidence.
import { type PreparedDraft } from 'src/ai/draft';
import { Button, Callout, Checkbox, color, focusNode, SelectField, Small, TextButton } from 'src/components/ui';

export type FactPickerProps = {
  prepared: PreparedDraft;
  jobOpeningId: string;
  excluded: ReadonlySet<string>;
  busy: boolean;
  // Why Claude cannot be asked (no key, budget), if it cannot.
  blocked?: string;
  actionLabel: string;
  note?: string;
  onJob: (jobOpeningId: string) => void;
  onToggle: (factId: string, use: boolean) => void;
  onConfirm: () => void;
  onCancel: () => void;
  onOpenDraft?: (draftId: string) => void;
};

const heading = { margin: 0, fontSize: 13, fontWeight: 600 } as const;
const plainList = { margin: 0, paddingLeft: 18, color: color.secondary } as const;

export const FactPicker = ({
  prepared,
  jobOpeningId,
  excluded,
  busy,
  blocked,
  actionLabel,
  note,
  onJob,
  onToggle,
  onConfirm,
  onCancel,
  onOpenDraft,
}: FactPickerProps) => {
  const used = prepared.facts.filter((fact) => !excluded.has(fact.id)).length;
  const reason = blocked ?? prepared.blocker ?? (used === 0 ? 'Keep at least one fact.' : undefined);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0, width: '100%' }}>
      {/* The picker replaces the button that opened it, so focus starts here. */}
      <p ref={focusNode} tabIndex={-1} style={{ margin: 0 }}>
        To {prepared.recipient.name || 'this contact'} · {prepared.recipient.address}
      </p>

      {prepared.existingDraftId && (
        <Callout title="There is already an unsent draft to this address.">
          {onOpenDraft && <TextButton onClick={() => onOpenDraft(prepared.existingDraftId!)}>Open it</TextButton>}
        </Callout>
      )}

      {prepared.jobs.length > 0 && (
        <SelectField
          id="knitting-draft-job"
          label="Job this is about"
          value={jobOpeningId}
          options={[
            { value: '', label: 'No particular job (speculative)' },
            ...prepared.jobs.map((job) => ({ value: job.id, label: job.name })),
          ]}
          onChange={onJob}
        />
      )}

      <fieldset style={{ margin: 0, padding: 0, border: 0, minWidth: 0 }}>
        <legend style={{ ...heading, padding: 0 }}>
          Facts about you to use ({used} of {prepared.facts.length})
        </legend>
        {prepared.facts.length === 0 && <Small>No fact is marked “Approved for outreach”.</Small>}
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {prepared.facts.map((fact) => (
            <Checkbox
              key={fact.id}
              id={`knitting-fact-${fact.id}`}
              label={fact.text}
              checked={!excluded.has(fact.id)}
              onChange={(checked) => onToggle(fact.id, checked)}
            />
          ))}
        </div>
        <Small>Only facts marked “Approved for outreach” are listed. Untick one to keep it out.</Small>
      </fieldset>

      <details>
        <summary style={{ cursor: 'pointer' }}>What Claude is told about them ({prepared.evidence.length})</summary>
        <ul style={plainList}>
          {prepared.evidence.map((item, at) => (
            <li key={at}>{item}</li>
          ))}
        </ul>
      </details>

      {prepared.earlier.length > 0 && <Small>Written before: {prepared.earlier.join('; ')}</Small>}
      {note && <Small>{note}</Small>}
      {reason && <Callout>{reason}</Callout>}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <Button variant="accent" onClick={onConfirm} disabled={busy || Boolean(reason) || Boolean(prepared.existingDraftId)}>
          {busy ? 'Writing…' : actionLabel}
        </Button>
        <Button onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
      {busy && <Small>This can take a minute. Nothing is sent to anyone.</Small>}
    </div>
  );
};
