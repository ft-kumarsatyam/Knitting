import { NOT_EDITABLE, EDITABLE_STATUSES } from 'src/ai/editable';
import { type FactSections } from 'src/ai/text-format';
import { DRAFT_TEXT, type EditorDraft, markHidden, statusWord, wordCount } from 'src/components/ai-screens';
import {
  Button,
  Callout,
  color,
  focusNode,
  Footer,
  List,
  ListRow,
  MOD_ENTER_HINT,
  onModEnter,
  radius,
  ReadOnlyField,
  Small,
  TextAreaField,
  TextField,
} from 'src/components/ui';

export type EditorText = { subject: string; body: string };

export type DraftEditorProps = {
  draft: EditorDraft;
  text: EditorText;
  preview: boolean;
  saving: boolean;
  savedAt?: string;
  error?: string;
  // The record changed elsewhere while there are unsaved edits.
  stale: boolean;
  facts: FactSections;
  marked: ReadonlySet<string>;
  // Where focus goes after the control that had it went away.
  focus?: 'discard' | 'redraft';
  onText: (text: EditorText) => void;
  onPreview: (preview: boolean) => void;
  onSave: () => void;
  onDiscard: () => void;
  onMark: (fact: string) => void;
  onRedraft: () => void;
};

export const DraftEditorView = ({
  draft,
  text,
  preview,
  saving,
  savedAt,
  error,
  stale,
  facts,
  marked,
  focus,
  onText,
  onPreview,
  onSave,
  onDiscard,
  onMark,
  onRedraft,
}: DraftEditorProps) => {
  const editable = EDITABLE_STATUSES.includes(draft.senderStatus);
  const dirty = text.subject !== draft.subject || text.body !== draft.body;
  const written = draft.subject.trim() !== '' || draft.body.trim() !== '';
  const listed = [...facts.used, ...facts.offered];

  return (
    <section
      aria-label="Draft"
      onKeyDown={onModEnter(() => {
        if (editable && dirty && !saving) onSave();
      })}
      style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0, width: '100%', fontSize: 13, color: color.text, overflowWrap: 'anywhere' }}
    >
      {draft.senderStatus === 'APPROVED' && <Callout tone="warning" title={DRAFT_TEXT.approved} />}
      {!editable && <Callout title={`Sender status: ${statusWord(draft.senderStatus)}.`}>{NOT_EDITABLE}</Callout>}
      {stale && <Callout tone="warning" title="This draft changed elsewhere.">Copy your text, then discard your changes.</Callout>}
      {draft.evidence.startsWith('Check before approving:') && (
        <Callout tone="warning" title="Check before approving.">
          <span style={{ whiteSpace: 'pre-wrap' }}>
            {draft.evidence.split('\n').slice(1).join('\n').split(/\n(?!- )/)[0]}
          </span>
        </Callout>
      )}

      <ReadOnlyField id="knitting-draft-to" label="To" value={draft.to} />

      <div role="group" aria-label="View" style={{ display: 'flex', gap: 4 }}>
        {[false, true].map((value) => (
          <button
            key={String(value)}
            type="button"
            ref={focus === 'discard' && (preview || !editable) && preview === value ? focusNode : undefined}
            aria-pressed={preview === value}
            onClick={() => onPreview(value)}
            style={{
              height: 24,
              padding: '0 8px',
              border: `1px solid ${color.outline}`,
              borderRadius: radius,
              background: preview === value ? color.frame : 'none',
              color: color.text,
              font: 'inherit',
              cursor: 'pointer',
            }}
          >
            {value ? 'Preview' : 'Edit'}
          </button>
        ))}
      </div>

      {preview || !editable ? (
        <div style={{ whiteSpace: 'pre-wrap', lineHeight: '22px' }}>
          <p style={{ margin: 0, fontWeight: 600 }}>{markHidden(text.subject) || 'No subject'}</p>
          <p style={{ margin: 0 }}>{markHidden(text.body) || 'No body'}</p>
        </div>
      ) : (
        <>
          <TextField
            id="knitting-draft-subject"
            label="Subject"
            takeFocus={focus === 'discard'}
            placeholder="Backend role at Northwind Labs"
            value={text.subject}
            onChange={(subject) => onText({ ...text, subject })}
          />
          <TextAreaField
            id="knitting-draft-body"
            label="Body"
            placeholder="Hi Asha,"
            rows={Math.min(24, Math.max(10, text.body.split('\n').length + 2))}
            value={text.body}
            onChange={(body) => onText({ ...text, body })}
          />
        </>
      )}

      {error && (
        <p role="alert" style={{ margin: 0, color: color.danger }}>
          {error}
        </p>
      )}

      <Footer
        note={[
          `${wordCount(text.body)} words`,
          `Version ${draft.draftVersion}`,
          savedAt && `saved ${savedAt}`,
          dirty && '• Unsaved changes',
        ]
          .filter(Boolean)
          .join(' · ')}
      >
        <Button onClick={onDiscard} disabled={!dirty || saving}>
          Discard changes
        </Button>
        <Button variant="accent" onClick={onSave} disabled={!editable || !dirty || saving} title={MOD_ENTER_HINT}>
          {saving ? 'Saving…' : 'Save draft'}
        </Button>
      </Footer>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Facts used</h2>
        {listed.length === 0 ? (
          <Small>No facts recorded. This draft was written by hand.</Small>
        ) : (
          <>
            <List label="Facts used">
              {listed.map((fact) => (
                <ListRow
                  key={fact}
                  title={<span style={{ fontWeight: 400, textDecoration: marked.has(fact) ? 'line-through' : 'none' }}>{fact}</span>}
                  action={
                    editable && (
                      <Button small onClick={() => onMark(fact)} ariaLabel={`${marked.has(fact) ? 'Keep' : 'Remove'}: ${fact}`}>
                        {marked.has(fact) ? 'Keep' : 'Remove'}
                      </Button>
                    )
                  }
                >
                  {facts.offered.includes(fact) && <Small>Given to Claude, which did not report using it.</Small>}
                </ListRow>
              ))}
            </List>
            {editable && <Small>{DRAFT_TEXT.removeNote}</Small>}
          </>
        )}
        {editable && (
          <div>
            <Button takeFocus={focus === 'redraft'} onClick={onRedraft} disabled={dirty || !draft.contactMethodId}>
              {marked.size > 0 ? 'Redraft without these facts' : written ? 'Redraft with Claude' : 'Draft with Claude'}
            </Button>
          </div>
        )}
        {editable && dirty && <Small>{DRAFT_TEXT.saveFirst}</Small>}
        {draft.model && <Small>{[draft.model, draft.promptVersion && `prompt ${draft.promptVersion}`].filter(Boolean).join(' · ')}</Small>}
      </div>
    </section>
  );
};
