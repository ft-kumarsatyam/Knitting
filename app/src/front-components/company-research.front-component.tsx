import { useCallback, useEffect, useMemo, useState } from 'react';
import { CoreApiClient } from 'twenty-client-sdk/core';
import { RestApiClient } from 'twenty-client-sdk/rest';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, navigate, useRecordId } from 'twenty-sdk/front-component';

import { type AiStatus, type CompanyContext, createAiApi } from 'src/ai/api';
import { type PreparedDraft } from 'src/ai/draft';
import { describeAiStatus, describeResearch, fetchResearch, type ResearchRecord } from 'src/components/ai-screens';
import { type OverrideForm, type ResearchForm, ResearchFormView, ResearchResultView } from 'src/components/company-research-view';
import { FactPicker } from 'src/components/draft-facts-view';
import { Button, Callout, color, ErrorMessage, Note, Section, SelectField, SkeletonRows, Small } from 'src/components/ui';
import { COMPANY_RESEARCH_COMPONENT_ID } from 'src/constants/universal-identifiers';
import { createDiscoveryApi } from 'src/discovery/api';

type Loaded = { research?: ResearchRecord; status: AiStatus; context: CompanyContext };

type Picker = { prepared: PreparedDraft; jobOpeningId: string; excluded: Set<string> };

const message = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));

const openDraft = (draftId: string) =>
  navigate(AppPath.RecordShowPage, { objectNameSingular: 'outreachMessage', objectRecordId: draftId });

const describeCheck = ({ state, reason, errors }: { state: string; reason: string; errors: string[] }) =>
  [`Result: ${state.toLowerCase().replace(/_/g, ' ')}.`, reason, ...errors].filter(Boolean).join(' ');

const CompanyResearch = () => {
  const companyId = useRecordId();
  const api = useMemo(() => createAiApi(new RestApiClient()), []);
  const [data, setData] = useState<Loaded>();
  const [loadError, setLoadError] = useState<string>();
  const [form, setForm] = useState<ResearchForm>({ personId: '', pastedNote: '', pastedLink: '' });
  const [override, setOverride] = useState<OverrideForm>();
  const [contactMethodId, setContactMethodId] = useState('');
  const [picker, setPicker] = useState<Picker>();
  // Which button gets focus back when what replaced it is closed.
  const [returnTo, setReturnTo] = useState<'override' | 'facts'>();
  const [busy, setBusy] = useState<'research' | 'override' | 'prepare' | 'draft' | 'verify'>();
  const [checked, setChecked] = useState<{ contactMethodId: string; text: string }>();
  const [problem, setProblem] = useState<{ at: 'research' | 'draft'; text: string }>();
  const [notice, setNotice] = useState<string>();

  const load = useCallback(async () => {
    if (!companyId) return;

    try {
      const [research, status, context] = await Promise.all([
        fetchResearch(new CoreApiClient(), companyId),
        api.status(),
        api.companyContext(companyId),
      ]);

      setData({ research, status, context });
      setLoadError(undefined);
    } catch (reason) {
      setLoadError(message(reason));
    }
  }, [api, companyId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loadError) return <ErrorMessage message={`Could not load research: ${loadError}`} onRetry={() => void load()} />;
  if (!data || !companyId) return <SkeletonRows label="Loading research" />;

  const status = describeAiStatus(data.status);
  const research = data.research && describeResearch(data.research);

  const act = async (kind: NonNullable<typeof busy>, at: 'research' | 'draft', work: () => Promise<void>) => {
    setBusy(kind);
    setProblem(undefined);
    setNotice(undefined);

    try {
      await work();
    } catch (reason) {
      setProblem({ at, text: message(reason) });
      // A failed task can still have cost something.
      void load();
    } finally {
      setBusy(undefined);
    }
  };

  const runResearch = () =>
    act('research', 'research', async () => {
      const result = await api.research({
        companyId,
        personId: form.personId || undefined,
        pastedNote: form.pastedNote,
        pastedLink: form.pastedLink,
      });

      setNotice(result.reused ? 'Nothing changed since the last research, so it is shown again at no cost.' : 'Research saved.');
      await load();
    });

  const saveOverride = () =>
    act('override', 'research', async () => {
      await api.overrideScore(data.research!.id, Number(override!.score.trim() || NaN), override!.reason);
      setOverride(undefined);
      setReturnTo('override');
      await load();
    });

  const chosen = data.context.contacts.find((contact) => contact.contactMethodId === contactMethodId);

  const checkAddress = () =>
    act('verify', 'draft', async () => {
      const result = await createDiscoveryApi(new RestApiClient()).verifyEmail(contactMethodId);

      setChecked({ contactMethodId, text: describeCheck(result) });
      await load();
    });

  const prepare = (jobOpeningId: string, excluded?: Set<string>) =>
    act('prepare', 'draft', async () => {
      const prepared = await api.prepareDraft({ contactMethodId, jobOpeningId: jobOpeningId || undefined });

      setPicker({ prepared, jobOpeningId, excluded: excluded ?? new Set(prepared.removedFactIds) });
    });

  const makeDraft = () =>
    act('draft', 'draft', async () => {
      const result = await api.draft(
        { contactMethodId, jobOpeningId: picker!.jobOpeningId || undefined },
        [...picker!.excluded],
      );

      setPicker(undefined);
      await openDraft(result.draftId);
    });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, minWidth: 0, width: '100%', fontSize: 13, color: color.text, overflowWrap: 'anywhere' }}>
      <Section title="Research and lead score">
        {status.warning && <Callout tone="warning" title={status.warning} />}
        <ResearchResultView
          research={research}
          override={override}
          busy={Boolean(busy)}
          returnFocus={returnTo === 'override'}
          onOverrideChange={(form) => {
            if (!form) setReturnTo('override');
            setOverride(form);
          }}
          onOverrideSave={() => void saveOverride()}
        />
        <ResearchFormView
          form={form}
          context={data.context}
          hasResearch={Boolean(research)}
          busy={busy === 'research'}
          blocked={status.blocked}
          onChange={setForm}
          onRun={() => void runResearch()}
        />
        {notice && <Note role="status">{notice}</Note>}
        {problem?.at === 'research' && <ErrorMessage message={problem.text} />}
        <Small>{status.spend}</Small>
      </Section>

      <Section title="Draft an email" description="Makes a draft to review in the sender. Nothing is sent from here.">
        {data.context.contacts.length === 0 ? (
          <Note>No one at this company has an email address recorded yet.</Note>
        ) : picker ? (
          <FactPicker
            prepared={picker.prepared}
            jobOpeningId={picker.jobOpeningId}
            excluded={picker.excluded}
            busy={busy === 'draft'}
            blocked={status.blocked}
            actionLabel="Create draft"
            onJob={(jobOpeningId) => void prepare(jobOpeningId, picker.excluded)}
            onToggle={(factId, use) => {
              const excluded = new Set(picker.excluded);

              if (use) excluded.delete(factId);
              else excluded.add(factId);
              setPicker({ ...picker, excluded });
            }}
            onConfirm={() => void makeDraft()}
            onCancel={() => {
              setReturnTo('facts');
              setPicker(undefined);
            }}
            onOpenDraft={(draftId) => void openDraft(draftId)}
          />
        ) : (
          <>
            <SelectField
              id="knitting-draft-contact"
              label="To"
              value={contactMethodId}
              options={[
                { value: '', label: 'Choose a contact' },
                ...data.context.contacts.map((contact) => ({
                  value: contact.contactMethodId,
                  label: `${contact.name} · ${contact.address}${contact.verificationState === 'VALID' ? '' : ' (not Valid)'}`,
                })),
              ]}
              onChange={setContactMethodId}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <Button takeFocus={returnTo === 'facts'} onClick={() => void prepare('')} disabled={!contactMethodId || Boolean(busy)}>
                Choose facts
              </Button>
              {chosen && chosen.verificationState !== 'VALID' && (
                <Button onClick={() => void checkAddress()} disabled={Boolean(busy)}>
                  {busy === 'verify' ? 'Checking…' : 'Check this address'}
                </Button>
              )}
            </div>
            {chosen && chosen.verificationState !== 'VALID' && (
              <Small>Only a Valid address can be emailed. A check with Hunter uses half a credit.</Small>
            )}
            {checked && checked.contactMethodId === contactMethodId && <Note role="status">{checked.text}</Note>}
          </>
        )}
        {problem?.at === 'draft' && <ErrorMessage message={problem.text} />}
      </Section>
    </div>
  );
};

export default defineFrontComponent({
  universalIdentifier: COMPANY_RESEARCH_COMPONENT_ID,
  name: 'knitting-company-research',
  description: 'Company research, lead score and starting a draft. Cannot approve or send.',
  component: CompanyResearch,
});
