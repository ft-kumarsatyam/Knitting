import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CoreApiClient } from 'twenty-client-sdk/core';
import { RestApiClient } from 'twenty-client-sdk/rest';
import { defineFrontComponent } from 'twenty-sdk/define';
import { useRecordId } from 'twenty-sdk/front-component';

import { createAiApi } from 'src/ai/api';
import { type PreparedDraft } from 'src/ai/draft';
import { parseFacts } from 'src/ai/text-format';
import { describeAiStatus, DRAFT_TEXT, type EditorDraft, fetchEditorDraft } from 'src/components/ai-screens';
import { DraftEditorView, type EditorText } from 'src/components/draft-editor-view';
import { FactPicker } from 'src/components/draft-facts-view';
import { ErrorMessage, Note, SkeletonRows, Small } from 'src/components/ui';
import { DRAFT_EDITOR_COMPONENT_ID } from 'src/constants/universal-identifiers';

// The sender writes its status back, and the subject can be edited in the record title.
const REFRESH_MS = 10_000;

type Picker = { prepared: PreparedDraft; jobOpeningId: string; excluded: Set<string>; blocked?: string; spend: string };

const message = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));

const DraftEditor = () => {
  const recordId = useRecordId();
  const api = useMemo(() => createAiApi(new RestApiClient()), []);
  // The saved record the editor started from, and what is in the fields now.
  const [draft, setDraft] = useState<EditorDraft | null>();
  const [text, setText] = useState<EditorText>({ subject: '', body: '' });
  const [stale, setStale] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const [error, setError] = useState<string>();
  const [savedAt, setSavedAt] = useState<string>();
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState<'save' | 'prepare' | 'draft'>();
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [picker, setPicker] = useState<Picker>();
  const [focus, setFocus] = useState<'discard' | 'redraft'>();
  const current = useRef<{ draft?: EditorDraft | null; text: EditorText }>({ text });

  current.current = { draft, text };

  const show = (next: EditorDraft | null) => {
    setDraft(next);
    setText({ subject: next?.subject ?? '', body: next?.body ?? '' });
    setStale(false);
  };

  const load = useCallback(
    async (replace = false) => {
      if (!recordId) return;

      try {
        const next = (await fetchEditorDraft(new CoreApiClient(), recordId)) ?? null;
        const { draft: before, text: typed } = current.current;
        const dirty = before && (typed.subject !== before.subject || typed.body !== before.body);

        // Never overwrite what the owner is typing.
        if (replace || !dirty || !next) show(next);
        else if (next.subject !== before.subject || next.body !== before.body) setStale(true);
        else setDraft(next);

        setLoadError(undefined);
      } catch (reason) {
        setLoadError(message(reason));
      }
    },
    [recordId],
  );

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);

    return () => clearInterval(timer);
  }, [load]);

  if (draft === undefined) {
    return loadError ? (
      <ErrorMessage message={`Could not load the draft: ${loadError}`} onRetry={() => void load()} />
    ) : (
      <SkeletonRows label="Loading the draft" />
    );
  }
  if (draft === null) return <Note>This draft was not found. It may have been deleted.</Note>;

  const save = async () => {
    setBusy('save');
    setError(undefined);

    try {
      const saved = await api.saveDraft(draft.id, text, { subject: draft.subject, body: draft.body });

      show({ ...draft, ...saved });
      setSavedAt(new Date().toTimeString().slice(0, 5));
    } catch (reason) {
      setError(`Could not save: ${message(reason)} Your text is still here.`);
    } finally {
      setBusy(undefined);
    }
  };

  const prepare = async (jobOpeningId: string, excluded?: Set<string>) => {
    setBusy('prepare');
    setError(undefined);

    try {
      const [prepared, status] = await Promise.all([
        api.prepareDraft({ draftId: draft.id, jobOpeningId: jobOpeningId || undefined }),
        api.status(),
      ]);
      const { blocked, spend } = describeAiStatus(status);

      setPicker({
        prepared,
        jobOpeningId,
        blocked,
        spend,
        excluded:
          excluded ??
          new Set([
            ...prepared.removedFactIds,
            ...prepared.facts.filter((fact) => marked.has(fact.text)).map((fact) => fact.id),
          ]),
      });
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(undefined);
    }
  };

  const redraft = async () => {
    setBusy('draft');
    setError(undefined);

    try {
      await api.draft({ draftId: draft.id, jobOpeningId: picker!.jobOpeningId || undefined }, [...picker!.excluded]);
      setPicker(undefined);
      setFocus('redraft');
      setMarked(new Set());
      await load(true);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(undefined);
    }
  };

  if (picker) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%', fontSize: 13 }}>
        <FactPicker
          prepared={picker.prepared}
          jobOpeningId={picker.jobOpeningId}
          excluded={picker.excluded}
          busy={busy === 'draft'}
          blocked={picker.blocked}
          actionLabel="Redraft"
          note={DRAFT_TEXT.replaceNote}
          onJob={(jobOpeningId) => void prepare(jobOpeningId, picker.excluded)}
          onToggle={(factId, use) => {
            const excluded = new Set(picker.excluded);

            if (use) excluded.delete(factId);
            else excluded.add(factId);
            setPicker({ ...picker, excluded });
          }}
          onConfirm={() => void redraft()}
          onCancel={() => {
            setFocus('redraft');
            setPicker(undefined);
          }}
        />
        {error && <ErrorMessage message={error} />}
        <Small>{picker.spend}</Small>
      </div>
    );
  }

  return (
    <DraftEditorView
      draft={draft}
      text={text}
      preview={preview}
      saving={busy === 'save'}
      savedAt={savedAt}
      error={error}
      stale={stale}
      facts={parseFacts(draft.factsUsed)}
      marked={marked}
      focus={focus}
      onText={(next) => {
        // Cleared so that a later discard moves focus again.
        setFocus(undefined);
        setText(next);
      }}
      onPreview={setPreview}
      onSave={() => void save()}
      onDiscard={() => {
        setError(undefined);
        setFocus('discard');
        void load(true);
        setText({ subject: draft.subject, body: draft.body });
      }}
      onMark={(fact) => {
        const next = new Set(marked);

        if (next.has(fact)) next.delete(fact);
        else next.add(fact);
        setMarked(next);
      }}
      onRedraft={() => void prepare('')}
    />
  );
};

export default defineFrontComponent({
  universalIdentifier: DRAFT_EDITOR_COMPONENT_ID,
  name: 'knitting-draft-editor',
  description: 'Edit a draft, see the facts it used and redraft without some of them. Cannot approve or send.',
  component: DraftEditor,
});
