// The fact check beside a draft. It reads the same "Evidence" lines the sender shows at Approve.
import { isEditable } from 'src/ai/editable';
import { type FactState, readFactCheck } from 'src/ai/fact-lines';
import { markHidden } from 'src/components/ai-screens';
import { Button, color, Small, type StatusDisplay, StatusTag } from 'src/components/ui';

type QueryClient = { query: (selection: any) => Promise<any> };

export type FactCheckDraft = { subject: string; body: string; evidence: string; senderStatus: string; sentAt?: string };

export const fetchFactCheckDraft = async (client: QueryClient, draftId: string): Promise<FactCheckDraft | undefined> => {
  const record = (
    await client.query({
      outreachMessage: {
        __args: { filter: { id: { eq: draftId } } },
        id: true,
        subject: true,
        body: true,
        evidence: true,
        senderStatus: true,
        sentAt: true,
      },
    })
  )?.outreachMessage;

  return record
    ? {
        subject: record.subject ?? '',
        body: record.body ?? '',
        evidence: record.evidence ?? '',
        senderStatus: record.senderStatus ?? 'DRAFT',
        sentAt: record.sentAt ?? undefined,
      }
    : undefined;
};

// No state is green: even "Nothing flagged" is one model's reading, not a confirmation.
const STATES: Record<FactState, StatusDisplay> = {
  NONE: { word: 'Not checked', glyph: '–', tone: 'gray' },
  NOT_RUN: { word: 'Not checked', glyph: '–', tone: 'gray' },
  STALE: { word: 'Out of date', glyph: '↻', tone: 'orange' },
  FAILED: { word: 'Did not finish', glyph: '✕', tone: 'red' },
  INCOMPLETE: { word: 'Incomplete', glyph: '⚠︎', tone: 'orange' },
  FLAGGED: { word: 'Points to check', glyph: '⚠︎', tone: 'orange' },
  CLEAR: { word: 'Nothing flagged', glyph: '–', tone: 'gray' },
};

export const describeFactCheck = (draft: FactCheckDraft) => {
  const check = readFactCheck(draft.evidence, draft.subject, draft.body);
  const text = check.summary.replace(/^Fact check: /, '');

  return {
    state: check.state,
    status: STATES[check.state],
    summary: text ? `${text[0].toUpperCase()}${text.slice(1)}` : 'This text has not been checked against your facts and sources.',
    details: check.details.map(markHidden),
    editable: isEditable(draft),
    hasText: draft.body.trim() !== '',
  };
};

export type FactCheckModel = ReturnType<typeof describeFactCheck>;

export const FactCheckView = ({
  model,
  busy,
  blocked,
  error,
  spend,
  onCheck,
}: {
  model: FactCheckModel;
  busy: boolean;
  blocked?: string;
  error?: string;
  spend?: string;
  onCheck: () => void;
}) => (
  <section
    aria-label="Fact check"
    style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%', minWidth: 0, fontSize: 13, color: color.text, overflowWrap: 'anywhere' }}
  >
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
      <StatusTag status={model.status} />
      <span role="status">{model.summary}</span>
    </div>
    {model.details.length > 0 && (
      <ul style={{ margin: 0, paddingLeft: 18, color: color.secondary }}>
        {model.details.map((detail, at) => (
          <li key={at}>{detail}</li>
        ))}
      </ul>
    )}
    {model.editable ? (
      <div>
        <Button onClick={onCheck} disabled={busy || !model.hasText || Boolean(blocked)}>
          {busy ? 'Checking…' : model.state === 'NONE' || model.state === 'NOT_RUN' ? 'Check facts' : 'Check again'}
        </Button>
      </div>
    ) : (
      <Small>This email has left the draft stage, so it is not checked again.</Small>
    )}
    {model.editable && (
      <Small>
        {model.hasText
          ? 'A second Claude pass over the saved text against your approved facts and the sources. Save your edits first. It can be wrong in both directions.'
          : 'Write the text first.'}
      </Small>
    )}
    {blocked && <Small>{blocked}</Small>}
    {error && (
      <p role="alert" style={{ margin: 0, color: color.danger }}>
        {error}
      </p>
    )}
    {spend && <Small>{spend}</Small>}
  </section>
);
