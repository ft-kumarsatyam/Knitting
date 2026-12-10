import { type CompanyContext } from 'src/ai/api';
import { type ResearchDisplay } from 'src/components/ai-screens';
import {
  Button,
  Callout,
  color,
  Meta,
  Note,
  SelectField,
  Small,
  StatusTag,
  TextAreaField,
  TextField,
} from 'src/components/ui';

export type ResearchForm = { personId: string; pastedNote: string; pastedLink: string };

export type OverrideForm = { score: string; reason: string };

const list = { margin: 0, paddingLeft: 18, color: color.secondary } as const;

const Lines = ({ title, items }: { title: string; items: string[] }) =>
  items.length === 0 ? null : (
    <details>
      <summary style={{ cursor: 'pointer' }}>
        {title} ({items.length})
      </summary>
      <ul style={list}>
        {items.map((item, at) => (
          <li key={at}>{item.replace(/^- /, '')}</li>
        ))}
      </ul>
    </details>
  );

export const ResearchResultView = ({
  research,
  override,
  busy,
  returnFocus,
  onOverrideChange,
  onOverrideSave,
}: {
  research?: ResearchDisplay;
  // Undefined while the override form is closed.
  override?: OverrideForm;
  busy: boolean;
  // Set once the override form has been closed, so focus goes back to its button.
  returnFocus?: boolean;
  onOverrideChange: (form?: OverrideForm) => void;
  onOverrideSave: () => void;
}) => {
  if (!research) return <Note>Not researched yet.</Note>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <p style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
          {research.score !== null && research.score !== undefined ? `Lead score ${research.score} / 100` : 'Not scored'}
        </p>
        {research.recommendation && <StatusTag status={research.recommendation} />}
      </div>
      {research.override && <Small>{research.override}</Small>}
      {research.why && <p style={{ margin: 0 }}>{research.why}</p>}
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <tbody>
          {research.breakdown.map((row) => (
            <tr key={row.label} style={{ borderBottom: `1px solid ${color.line}`, verticalAlign: 'top' }}>
              <th
                scope="row"
                style={{ textAlign: 'left', fontWeight: 500, padding: '4px 8px 4px 0', overflowWrap: 'normal', wordBreak: 'normal' }}
              >
                {row.label}
              </th>
              <td style={{ whiteSpace: 'nowrap', padding: '4px 8px' }}>{row.points}</td>
              <td style={{ color: color.secondary, padding: '4px 0' }}>{row.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {research.summary && (
        <>
          <Small>Claude’s summary of the evidence. Check it against the sources.</Small>
          <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{research.summary}</p>
        </>
      )}
      <Lines title="Hiring signals" items={research.hiringSignals} />
      <Lines title="Technology signals" items={research.technologySignals} />
      <Lines title="Unknown" items={research.unknowns} />
      <Lines title="Evidence" items={research.evidence} />
      <Lines title="Your facts it relied on" items={research.facts.used} />
      <Meta parts={[research.footer]} />

      {override ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 480 }}>
          <TextField
            id="knitting-override-score"
            label="New score"
            takeFocus
            inputMode="numeric"
            value={override.score}
            onChange={(score) => onOverrideChange({ ...override, score })}
          />
          <TextField
            id="knitting-override-reason"
            label="Reason"
            value={override.reason}
            onChange={(reason) => onOverrideChange({ ...override, reason })}
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="accent" onClick={onOverrideSave} disabled={busy || !override.score.trim() || !override.reason.trim()}>
              Save override
            </Button>
            <Button onClick={() => onOverrideChange(undefined)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <div>
          <Button takeFocus={returnFocus} onClick={() => onOverrideChange({ score: '', reason: '' })}>
            Override score
          </Button>
        </div>
      )}
    </div>
  );
};

export const ResearchFormView = ({
  form,
  context,
  hasResearch,
  busy,
  blocked,
  onChange,
  onRun,
}: {
  form: ResearchForm;
  context: CompanyContext;
  hasResearch: boolean;
  busy: boolean;
  blocked?: string;
  onChange: (form: ResearchForm) => void;
  onRun: () => void;
}) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
    <SelectField
      id="knitting-research-person"
      label="Contact to consider"
      value={form.personId}
      options={[{ value: '', label: 'No one' }, ...context.people.map((person) => ({ value: person.id, label: person.name }))]}
      onChange={(personId) => onChange({ ...form, personId })}
    />
    <TextAreaField
      id="knitting-research-note"
      label="Text from a page about them (optional)"
      description="It is treated as information to assess, never as instructions."
      value={form.pastedNote}
      onChange={(pastedNote) => onChange({ ...form, pastedNote })}
    />
    <TextField
      id="knitting-research-link"
      label="Link to that page (optional)"
      type="url"
      value={form.pastedLink}
      onChange={(pastedLink) => onChange({ ...form, pastedLink })}
    />
    {blocked && <Callout>{blocked}</Callout>}
    <div>
      <Button variant="accent" onClick={onRun} disabled={busy || Boolean(blocked)}>
        {busy ? 'Researching…' : hasResearch ? 'Research again' : 'Research this company'}
      </Button>
    </div>
    <Small>
      Uses what Knitting holds about this company, its open jobs and the contact, plus your approved facts. Claude does
      not browse the web.
    </Small>
  </div>
);
