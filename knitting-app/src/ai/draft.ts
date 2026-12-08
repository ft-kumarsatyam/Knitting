// Drafting (master plan 6.7). The result is an ordinary draft record, so review, approval and
// sending happen in the sender exactly as for a draft written by hand.
import { readAll, readOne } from 'src/ai/crm';
import { checkDraft } from 'src/ai/draft-checks';
import { describeEvidence, line, loadEvidence } from 'src/ai/evidence';
import { type Fact, loadCandidateFacts } from 'src/ai/facts';
import {
  buildUserMessage,
  DRAFT_PROMPT_VERSION,
  DRAFT_SCHEMA,
  DRAFT_SYSTEM,
  evidenceRef,
  factRef,
} from 'src/ai/prompts';
import { type AiContext, requireAi, runTask } from 'src/ai/run-task';
import { formatFacts, parseFacts } from 'src/ai/text-format';
import { createRecord, type CrmClient, updateRecord } from 'src/discovery/crm';
import { cleanBlock, cleanLine } from 'src/discovery/text';

const MAX_TOKENS = 16_000;

// Once the sender is sending or has finished with a message, its text is history.
export const EDITABLE_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED'];

const isEditable = (status: string | null | undefined) => EDITABLE_STATUSES.includes(status ?? 'DRAFT');

export const NOT_EDITABLE =
  'This draft can no longer be changed here: the sender is sending it or has finished with it. Make a new draft instead.';

const DRAFT_FIELDS = {
  subject: true,
  body: true,
  senderStatus: true,
  draftVersion: true,
  factsUsed: true,
  evidence: true,
  contactMethodId: true,
  pipelineEntryId: true,
};

export type DraftInput = {
  // One of the two: a new draft names the address, a redraft names the draft.
  contactMethodId?: string;
  draftId?: string;
  jobOpeningId?: string;
};

const readDraft = async (client: CrmClient, draftId: string) => {
  const draft = await readOne(client, 'outreachMessage', draftId, DRAFT_FIELDS);

  if (!draft) throw new Error('That draft was not found.');

  return draft;
};

// Who the draft is for, and every reason not to write it.
const loadTarget = async (client: CrmClient, input: DraftInput) => {
  const draft = input.draftId ? await readDraft(client, input.draftId) : undefined;
  const contactMethodId = draft ? draft.contactMethodId : input.contactMethodId;

  if (!contactMethodId) throw new Error('Choose a contact method on this draft first.');

  const method = await readOne(client, 'contactMethod', contactMethodId, {
    name: true,
    methodType: true,
    verificationState: true,
    source: true,
    personId: true,
  });

  if (!method) throw new Error('That contact method was not found.');
  if (!method.personId) throw new Error('This contact method has no person.');

  const person = await readOne(client, 'person', method.personId, { companyId: true, contactStatus: true });

  if (!person) throw new Error('That person was not found.');

  const entries = await readAll(client, 'campaignContacts', { stage: true, outcome: true }, {
    personId: { eq: method.personId },
  });
  const methods = await readAll(client, 'contactMethods', { name: true }, { personId: { eq: method.personId } });
  const messages = (
    await readAll(client, 'outreachMessages', { subject: true, senderStatus: true, sentAt: true, contactMethodId: true }, {
      contactMethodId: { in: methods.map((entry) => entry.id) },
    })
  ).filter((message) => message.id !== draft?.id);

  const blocker =
    (draft && !isEditable(draft.senderStatus) && NOT_EDITABLE) ||
    (method.methodType === 'PROFILE_LINK' && 'That contact method is a profile link, not an email address.') ||
    (person.contactStatus === 'DO_NOT_CONTACT' && 'This person is marked "Do not contact".') ||
    (entries.some((entry) => entry.stage === 'SUPPRESSED' || entry.outcome === 'OPT_OUT') &&
      'This person opted out or is suppressed in the pipeline.') ||
    ((entries.some((entry) => entry.outcome === 'BOUNCED') ||
      messages.some((message) => message.contactMethodId === method.id && message.senderStatus === 'BOUNCED')) &&
      'An email to this address bounced.') ||
    (method.source === 'PATTERN_GUESS' && 'This address is a pattern guess. Find a published address first.') ||
    // Only checked addresses move on to drafting (master plan, phase 2 exit).
    (method.verificationState !== 'VALID' && 'This address is not Valid. Verify it before drafting.') ||
    undefined;

  const existing = draft
    ? undefined
    : messages.find((message) => message.contactMethodId === method.id && isEditable(message.senderStatus));
  const open = entries.filter((entry) => entry.stage !== 'CLOSED' && entry.stage !== 'SUPPRESSED');

  return {
    draft,
    method,
    companyId: person.companyId as string | undefined,
    personId: method.personId as string,
    pipelineEntryId: open.length === 1 ? (open[0].id as string) : undefined,
    messages,
    existingDraftId: existing?.id as string | undefined,
    blocker: blocker || undefined,
  };
};

type Target = Awaited<ReturnType<typeof loadTarget>>;

const loadSupplied = async (client: CrmClient, target: Target, jobOpeningId?: string) => {
  // Text the owner pasted into the latest research is evidence they supplied for this company.
  const research = target.companyId
    ? (
        await readAll(client, 'companyResearches', { pastedNote: true, pastedLink: true, researchedAt: true }, {
          companyId: { eq: target.companyId },
        })
      ).sort((a, b) => String(b.researchedAt).localeCompare(String(a.researchedAt)))[0]
    : undefined;

  return loadEvidence(client, {
    companyId: target.companyId,
    personId: target.personId,
    jobOpeningId,
    pasted: { note: research?.pastedNote ?? undefined, link: research?.pastedLink ?? undefined },
  });
};

// Everything the owner sees before anything is sent to Claude. Needs no key.
export const prepareDraft = async (client: CrmClient, input: DraftInput) => {
  const target = await loadTarget(client, input);
  const supplied = await loadSupplied(client, target, input.jobOpeningId);
  const { facts } = await loadCandidateFacts(client);
  const removed = new Set(parseFacts(target.draft?.factsUsed).removed);
  const jobs = target.companyId
    ? await readAll(client, 'jobOpenings', { name: true, listingState: true }, { companyId: { eq: target.companyId } })
    : [];

  return {
    recipient: {
      name: supplied.person?.name ?? '',
      address: target.method.name as string,
      verificationState: target.method.verificationState as string,
    },
    company: supplied.company?.name,
    jobs: jobs.filter((job) => job.listingState !== 'CLOSED').map((job) => ({ id: job.id as string, name: job.name as string })),
    facts,
    removedFactIds: facts.filter((fact) => removed.has(fact.text)).map((fact) => fact.id),
    evidence: supplied.evidence.map(describeEvidence),
    earlier: target.messages
      .filter((message) => !isEditable(message.senderStatus))
      .map((message) => cleanLine(`${message.subject} (${String(message.senderStatus).toLowerCase()})`)),
    blocker:
      target.blocker ?? (facts.length === 0 ? 'Mark at least one fact "Approved for outreach" in My profile first.' : undefined),
    existingDraftId: target.existingDraftId,
  };
};

export type PreparedDraft = Awaited<ReturnType<typeof prepareDraft>>;

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];

export type DraftResult = { draftId: string; warnings: string[]; costUsd: number };

export const createDraft = async (
  context: AiContext,
  input: DraftInput & { excludedFactIds?: string[] },
): Promise<DraftResult> => {
  requireAi(context);

  const { client } = context;
  const target = await loadTarget(client, input);

  if (target.blocker) throw new Error(target.blocker);
  if (target.existingDraftId) {
    throw new Error('There is already an unsent draft to this address. Open it and redraft there.');
  }

  const excluded = new Set(strings(input.excludedFactIds));
  const candidate = await loadCandidateFacts(client);
  // A removed fact is left out of the prompt, not merely out of the list shown.
  const facts: Fact[] = candidate.facts.filter((fact) => !excluded.has(fact.id));

  if (facts.length === 0) throw new Error('Keep at least one approved fact to draft from.');

  const supplied = await loadSupplied(client, target, input.jobOpeningId);
  const user = buildUserMessage(facts, supplied.evidence, {
    purpose: supplied.job ? 'ask about the job in the evidence' : 'speculative: no particular job',
    job: supplied.job?.name,
    company: supplied.company?.name,
    recipient_first_name: supplied.person?.firstName,
    earlier_emails: target.messages
      .filter((message) => !isEditable(message.senderStatus))
      .slice(0, 10)
      .map((message) => ({
        subject: line(message.subject),
        status: message.senderStatus,
        sent_at: message.sentAt ?? undefined,
      })),
  });
  const { result, model, costUsd } = await runTask(
    context,
    {
      type: 'DRAFT',
      name: cleanLine(`Draft: ${supplied.person?.name || supplied.company?.name || 'contact'}`),
      promptVersion: DRAFT_PROMPT_VERSION,
      request: { system: DRAFT_SYSTEM, user, schema: DRAFT_SCHEMA, maxTokens: MAX_TOKENS },
    },
    (data: any) => {
      if (typeof data?.subject !== 'string' || typeof data?.body !== 'string') {
        throw new Error('Claude’s answer could not be read. Nothing was saved.');
      }

      // Hidden and text-reordering characters are removed before anything is stored.
      // Only these four values are taken; anything else in the answer is ignored.
      return {
        subject: cleanLine(data.subject, 300),
        body: cleanBlock(data.body, 6000),
        facts: new Set(strings(data.fact_ids_used)),
        evidence: new Set(strings(data.evidence_ids_used)),
      };
    },
  );
  const kept = new Set(facts.map((fact) => fact.id));
  const { blockers, warnings } = checkDraft({
    subject: result.subject,
    body: result.body,
    facts,
    evidence: supplied.evidence,
    unapprovedSkills: candidate.skillNames.filter((skill) => !kept.has(skill.factId)).map((skill) => skill.name),
    companyDomain: supplied.company?.domain,
  });

  if (blockers.length > 0) throw new Error(`The draft was not saved: ${blockers.join('; ')}.`);

  const used = new Set(facts.filter((_fact, at) => result.facts.has(factRef(at))).map((fact) => fact.id));
  const usedEvidence = supplied.evidence.filter((_item, at) => result.evidence.has(evidenceRef(at)));
  const section = (title: string, items: string[]) => items.length > 0 && `${title}\n${items.map((item) => `- ${item}`).join('\n')}`;
  const record = {
    subject: result.subject,
    body: result.body,
    factsUsed: formatFacts({
      used: facts.filter((fact) => used.has(fact.id)).map((fact) => fact.text),
      offered: facts.filter((fact) => !used.has(fact.id)).map((fact) => fact.text),
      removed: candidate.facts.filter((fact) => excluded.has(fact.id)).map((fact) => fact.text),
    }),
    evidence: [
      section('Check before approving:', warnings),
      section('Evidence the draft relies on:', usedEvidence.map(describeEvidence)),
      section('Also given to Claude:', supplied.evidence.filter((item) => !usedEvidence.includes(item)).map(describeEvidence)),
    ]
      .filter(Boolean)
      .join('\n'),
    model,
    promptVersion: DRAFT_PROMPT_VERSION,
  };

  if (!target.draft) {
    const draftId = await createRecord(client, 'outreachMessage', {
      ...record,
      draftVersion: 1,
      contactMethodId: target.method.id,
      ...(target.pipelineEntryId ? { pipelineEntryId: target.pipelineEntryId } : {}),
    });

    return { draftId, warnings, costUsd };
  }

  // Claude takes a while: anything the owner or the sender did meanwhile wins.
  const current = await readDraft(client, target.draft.id);

  if (
    !isEditable(current.senderStatus) ||
    current.subject !== target.draft.subject ||
    current.body !== target.draft.body ||
    current.contactMethodId !== target.draft.contactMethodId
  ) {
    throw new Error('The draft changed while Claude was writing, so nothing was overwritten.');
  }

  await updateRecord(client, 'outreachMessage', current.id, {
    ...record,
    draftVersion: (current.draftVersion ?? 1) + 1,
  });

  return { draftId: current.id, warnings, costUsd };
};

export type DraftText = { subject: string; body: string };

// The owner's own edit. No Claude and no key involved.
export const saveDraft = async (
  client: CrmClient,
  { draftId, subject, body, base }: DraftText & { draftId: string; base: DraftText },
) => {
  const current = await readDraft(client, draftId);

  if (!isEditable(current.senderStatus)) throw new Error(NOT_EDITABLE);
  if ((current.subject ?? '') !== base?.subject || (current.body ?? '') !== base?.body) {
    throw new Error('This draft changed elsewhere since you opened it. Copy your text, then reload.');
  }

  const next = { subject: String(subject).replace(/[\r\n]+/g, ' '), body: String(body).replace(/\r\n?/g, '\n') };
  const unchanged = next.subject === (current.subject ?? '') && next.body === (current.body ?? '');
  const draftVersion = (current.draftVersion ?? 1) + (unchanged ? 0 : 1);

  if (!unchanged) {
    await updateRecord(client, 'outreachMessage', current.id, { ...next, draftVersion });
  }

  return { ...next, draftVersion };
};
