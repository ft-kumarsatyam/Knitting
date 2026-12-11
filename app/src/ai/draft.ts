// Drafting (master plan 6.7). The result is an ordinary draft record, so review, approval and
// sending happen in the sender exactly as for a draft written by hand.
import { createHash } from 'node:crypto';

import { newestResearch } from 'src/ai/agent-note';
import { readAll, readOne } from 'src/ai/crm';
import { checkDraft } from 'src/ai/draft-checks';
import { EDITABLE_STATUSES, isEditable, NOT_EDITABLE, SENT_MARKS } from 'src/ai/editable';
import { block, describeEvidence, line, loadEvidence, readsAsInstructions, suspectDetails } from 'src/ai/evidence';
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
import { FACT_LINES, staleEvidence } from 'src/ai/fact-lines';
import { mailboxBlocker } from 'src/ai/recipient';
import { createRecord, type CrmClient, updateRecord } from 'src/discovery/crm';
import { cleanBlock, cleanLine } from 'src/discovery/text';

const MAX_TOKENS = 16_000;

export { EDITABLE_STATUSES, isEditable, NOT_EDITABLE };

// Shown first among the warnings of every draft Claude writes.
export const AI_NOTE =
  'This text was written by AI. Check every claim yourself: the automatic checks miss things, and they are not run again after an edit.';

const NEEDS_TEXT = 'A draft needs a subject and a body. Nothing was saved.';

// Facts the owner removed from this draft, by id: wording can change, ids do not. A draft
// saved by 0.7.2 has them inside "Facts used", and an older one has only the wording.
export const removedFactIds = (
  draft: { removedFactIds?: string | null; factsUsed?: string | null } | undefined,
  facts: Fact[],
): string[] => {
  const stored = draft?.removedFactIds?.split(/[,\s]+/).filter(Boolean);

  if (stored?.length) return stored;

  const { removed, removedIds } = parseFacts(draft?.factsUsed);

  return removedIds ?? facts.filter((fact) => removed.includes(fact.text)).map((fact) => fact.id);
};

const DRAFT_FIELDS = {
  subject: true,
  body: true,
  senderStatus: true,
  draftVersion: true,
  factsUsed: true,
  removedFactIds: true,
  evidence: true,
  contactMethodId: true,
  pipelineEntryId: true,
  ...SENT_MARKS,
};

// A repeatable record id: the CRM refuses to create the same one twice.
export const recordId = (key: string): string => {
  const hex = createHash('sha256').update(`knitting:${key}`).digest('hex');

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

const draftsEverTo = async (client: CrmClient, contactMethodId: string) =>
  (
    await readAll(client, 'outreachMessages', { subject: true }, {
      and: [{ contactMethodId: { eq: contactMethodId } }, { or: [{ deletedAt: { is: 'NULL' } }, { deletedAt: { is: 'NOT_NULL' } }] }],
    })
  ).length;

// Why a draft was refused, by type and not by words (Part B review M1). 'recipient' is about the
// person, the address or what was sent to it; 'content' is about the draft's own text. The agent
// code reads the kind to decide what an MCP key may be told (src/ai/agent/proposal.ts).
export class DraftRefusal extends Error {
  readonly kind: 'recipient' | 'content';

  constructor(kind: 'recipient' | 'content', message: string) {
    super(message);
    this.kind = kind;
  }
}

export type DraftInput = {
  // One of the two: a new draft names the address, a redraft names the draft.
  contactMethodId?: string;
  draftId?: string;
  jobOpeningId?: string;
};

export const readDraft = async (client: CrmClient, draftId: string) => {
  const draft = await readOne(client, 'outreachMessage', draftId, DRAFT_FIELDS);

  if (!draft) throw new Error('That draft was not found.');

  return draft;
};

// Who the draft is for, and every reason not to write it.
const loadTarget = async (client: CrmClient, input: DraftInput) => {
  const draft = input.draftId ? await readDraft(client, input.draftId) : undefined;
  const contactMethodId = draft ? draft.contactMethodId : input.contactMethodId;

  if (!contactMethodId) throw new DraftRefusal('recipient', 'Choose a contact method on this draft first.');

  const method = await readOne(client, 'contactMethod', contactMethodId, {
    name: true,
    methodType: true,
    verificationState: true,
    source: true,
    personId: true,
  });

  if (!method) throw new DraftRefusal('recipient', 'That contact method was not found.');
  if (!method.personId) throw new DraftRefusal('recipient', 'This contact method has no person.');

  const person = await readOne(client, 'person', method.personId, { companyId: true, contactStatus: true });

  if (!person) throw new DraftRefusal('recipient', 'That person was not found.');

  const entries = await readAll(client, 'campaignContacts', { stage: true, outcome: true }, {
    personId: { eq: method.personId },
  });
  const methods = await readAll(client, 'contactMethods', { name: true }, { personId: { eq: method.personId } });
  const messages = (
    await readAll(client, 'outreachMessages', { subject: true, senderStatus: true, contactMethodId: true, ...SENT_MARKS }, {
      contactMethodId: { in: methods.map((entry) => entry.id) },
    })
  ).filter((message) => message.id !== draft?.id);

  const blocker =
    (draft && !isEditable(draft) && NOT_EDITABLE) ||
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
    (await mailboxBlocker(client, method.id, method.name)) ||
    undefined;

  const existing = draft
    ? undefined
    : messages.find((message) => message.contactMethodId === method.id && isEditable(message));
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

export const loadSupplied = async (
  client: CrmClient,
  target: { companyId?: string; personId?: string },
  jobOpeningId?: string,
) => {
  // Text the owner pasted into the latest research is evidence they supplied for this company.
  // An agent note is not the owner's research and never stands in for it.
  const research = target.companyId
    ? newestResearch(
        await readAll(client, 'companyResearches', { pastedNote: true, pastedLink: true, researchedAt: true, promptVersion: true }, {
          companyId: { eq: target.companyId },
        }),
      )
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
  const removed = removedFactIds(target.draft, facts);
  const offered = facts.filter((fact) => !removed.includes(fact.id));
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
    // A fact removed from this draft is not offered for it again.
    facts: offered,
    removedFactIds: removed,
    evidence: supplied.evidence.map(describeEvidence),
    earlier: target.messages
      .filter((message) => !isEditable(message))
      .map((message) => cleanLine(`${message.subject} (${String(message.senderStatus).toLowerCase()})`)),
    blocker:
      target.blocker ??
      (facts.length === 0
        ? 'Mark at least one fact "Approved for outreach" in My profile first.'
        : offered.length === 0
          ? 'Every approved fact was removed from this draft.'
          : undefined),
    existingDraftId: target.existingDraftId,
  };
};

export type PreparedDraft = Awaited<ReturnType<typeof prepareDraft>>;

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];

export type DraftResult = { draftId: string; warnings: string[]; costUsd: number };

// A follow-up is a draft with its own instructions. Only followup.ts passes this: never a request.
export type DraftVariant = { system: string; promptVersion: string; purpose: string; earlierId: string; earlierBody: string; subject?: string };

// Text an agent wrote itself (src/ai/agent). It is saved as the same ordinary draft, but only
// after "gate" has looked at the cleaned text and not refused it. Only the agent code passes this.
export type WrittenDraft = {
  subject: string;
  body: string;
  // Ids of approved facts, as listed by get_profile_facts.
  factIds: string[];
  model: string;
  promptVersion: string;
  // Throws to refuse. Returns the lines for the "Check before approving" section, which take
  // the place of "Fact check: not run".
  gate: (text: { subject: string; body: string }) => Promise<string[]>;
};

export const createDraft = async (
  context: AiContext,
  input: DraftInput & { excludedFactIds?: string[] },
  variant?: DraftVariant,
  written?: WrittenDraft,
): Promise<DraftResult> => {
  requireAi(context);

  const { client } = context;
  const target = await loadTarget(client, input);

  if (target.blocker) throw new DraftRefusal('recipient', target.blocker);
  if (target.existingDraftId) {
    throw new DraftRefusal('recipient', 'There is already an unsent draft to this address. Open it and redraft there.');
  }

  const candidate = await loadCandidateFacts(client);
  // What was removed before stays removed, whatever this request says.
  const excluded = new Set([
    ...removedFactIds(target.draft, candidate.facts),
    ...strings(input.excludedFactIds).filter((id) => candidate.facts.some((fact) => fact.id === id)),
  ]);
  // A removed fact is left out of the prompt, not merely out of the list shown.
  const facts: Fact[] = candidate.facts.filter((fact) => !excluded.has(fact.id));

  if (facts.length === 0) throw new DraftRefusal('content', 'Keep at least one approved fact to draft from.');

  const supplied = await loadSupplied(client, target, input.jobOpeningId);
  const earlier = target.messages
    .filter((message) => !isEditable(message))
    .slice(0, 10)
    .map((message) => ({
      subject: line(message.subject),
      status: message.senderStatus,
      sent_at: message.sentAt ?? undefined,
      ...(variant && variant.earlierId === message.id ? { body: block(variant.earlierBody) } : {}),
    }));
  const user = buildUserMessage(
    facts,
    supplied.evidence,
    {
      job: supplied.job?.name,
      company: supplied.company?.name,
      recipient_first_name: supplied.person?.firstName,
      earlier_emails: earlier,
    },
    variant?.purpose ?? (supplied.job ? 'ask about the job in the evidence' : 'speculative: no particular job'),
  );
  const { result, model, costUsd } = written
    ? {
        result: {
          // The same cleaning as for an answer from Claude.
          subject: cleanLine(written.subject, 300),
          body: cleanBlock(written.body, 6000),
          facts: new Set(facts.flatMap((fact, at) => (written.factIds.includes(fact.id) ? [factRef(at)] : []))),
          evidence: new Set<string>(),
        },
        model: written.model,
        costUsd: 0,
      }
    : await runTask(
        context,
        {
          type: 'DRAFT',
          name: cleanLine(`Draft: ${supplied.person?.name || supplied.company?.name || 'contact'}`),
          promptVersion: variant?.promptVersion ?? DRAFT_PROMPT_VERSION,
          request: { system: variant?.system ?? DRAFT_SYSTEM, user, schema: DRAFT_SCHEMA, maxTokens: MAX_TOKENS },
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
  // A follow-up keeps the first email's subject so Gmail puts it in the same thread; the model's subject is not used.
  const subjectOf = variant?.subject ?? result.subject;
  const kept = new Set(facts.map((fact) => fact.id));
  const checks = checkDraft({
    subject: subjectOf,
    body: result.body,
    facts,
    evidence: supplied.evidence,
    unapprovedSkills: candidate.skillNames.filter((skill) => !kept.has(skill.factId)).map((skill) => skill.name),
    companyDomain: supplied.company?.domain,
    earlierContact: Boolean(variant),
  });

  if (checks.blockers.length > 0) throw new DraftRefusal('content', `The draft was not saved: ${checks.blockers.join('; ')}.`);

  // An agent's text is checked, sentence by sentence, before it is saved at all.
  const checkLines = written
    ? await written.gate({ subject: subjectOf, body: result.body })
    : [FACT_LINES.notRun];

  const suspicious = new Set([
    ...suspectDetails(supplied, earlier.map((message) => message.subject)),
    ...supplied.evidence.filter(readsAsInstructions).map((item) => item.label),
  ]);
  const warnings = [
    ...(suspicious.size > 0
      ? [
          `Some of what Claude was given reads like instructions to an AI. It was treated as data; check the draft did not follow it: ${[...suspicious].join('; ')}.`,
        ]
      : []),
    ...checks.warnings,
  ];

  const used = new Set(facts.filter((_fact, at) => result.facts.has(factRef(at))).map((fact) => fact.id));
  const usedEvidence = supplied.evidence.filter((_item, at) => result.evidence.has(evidenceRef(at)));
  const section = (title: string, items: string[]) => items.length > 0 && `${title}\n${items.map((item) => `- ${item}`).join('\n')}`;
  const record = {
    subject: subjectOf,
    body: result.body,
    factsUsed: formatFacts({
      used: facts.filter((fact) => used.has(fact.id)).map((fact) => fact.text),
      offered: facts.filter((fact) => !used.has(fact.id)).map((fact) => fact.text),
      removed: candidate.facts.filter((fact) => excluded.has(fact.id)).map((fact) => fact.text),
    }),
    ...(excluded.size > 0 ? { removedFactIds: [...excluded].join(', ') } : {}),
    evidence: [
      section('Check before approving:', [AI_NOTE, ...checkLines, ...warnings]),
      section('Evidence the draft relies on:', usedEvidence.map(describeEvidence)),
      section('Also given to Claude:', supplied.evidence.filter((item) => !usedEvidence.includes(item)).map(describeEvidence)),
    ]
      .filter(Boolean)
      .join('\n'),
    model,
    promptVersion: written?.promptVersion ?? variant?.promptVersion ?? DRAFT_PROMPT_VERSION,
  };

  if (!target.draft) {
    // An id that only one new draft to this address can have, so two requests cannot both save.
    const id = recordId(`draft:${target.method.id}:${await draftsEverTo(client, target.method.id)}`);
    // Claude takes a while: an opt-out or another draft recorded meanwhile wins.
    const now = await loadTarget(client, input);

    if (now.blocker || now.existingDraftId) {
      throw new DraftRefusal('recipient', now.blocker ?? 'A draft to this address appeared while Claude was writing, so nothing was saved.');
    }

    const draftId = await createRecord(client, 'outreachMessage', {
      id,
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
    !isEditable(current) ||
    current.factsUsed !== target.draft.factsUsed ||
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
  if (typeof subject !== 'string' || typeof body !== 'string' || !cleanLine(subject) || !cleanBlock(body)) {
    throw new Error(NEEDS_TEXT);
  }

  const current = await readDraft(client, draftId);

  if (!isEditable(current)) throw new Error(NOT_EDITABLE);
  if ((current.subject ?? '') !== base?.subject || (current.body ?? '') !== base?.body) {
    throw new Error('This draft changed elsewhere since you opened it. Copy your text, then reload.');
  }

  const next = { subject: subject.replace(/[\r\n]+/g, ' '), body: body.replace(/\r\n?/g, '\n') };
  const unchanged = next.subject === (current.subject ?? '') && next.body === (current.body ?? '');
  const draftVersion = (current.draftVersion ?? 1) + (unchanged ? 0 : 1);

  if (!unchanged) {
    // A fact check of the old text must not stand beside the new one.
    const evidence = staleEvidence(current.evidence, next.subject, next.body);

    await updateRecord(client, 'outreachMessage', current.id, {
      ...next,
      draftVersion,
      ...(evidence === undefined ? {} : { evidence }),
    });
  }

  return { ...next, draftVersion };
};
