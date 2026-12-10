// The fact checker: a second Claude pass over a draft, sentence by sentence, against the approved
// facts and the sources. Claude judges; this file decides what counts. A sentence it skips is
// "not checked", support it cannot name is "not backed", and anything that goes wrong is "did not
// finish". The result is written beside the draft and never changes its text, version or status.
import { BudgetStopError } from 'src/ai/budget';
import { readAll, readOne } from 'src/ai/crm';
import { isEditable, loadSupplied, NOT_EDITABLE, readDraft, removedFactIds } from 'src/ai/draft';
import { checkDraft } from 'src/ai/draft-checks';
import { line, readsAsInstructions, suspectDetails, type Evidence } from 'src/ai/evidence';
import { type Fact, loadCandidateFacts } from 'src/ai/facts';
import {
  ALSO_CHECK,
  FACT_LINES,
  type FactCheckRecord,
  NOT_BACKED,
  NOT_CHECKED,
  readFactCheck,
  textRef,
  writeFactLines,
} from 'src/ai/fact-lines';
import {
  buildUserMessage,
  evidenceRef,
  FACT_CHECK_PROMPT_VERSION,
  FACT_CHECK_SCHEMA,
  FACT_CHECK_SYSTEM,
  factRef,
} from 'src/ai/prompts';
import { type AiContext, requireAi, runTask } from 'src/ai/run-task';
import { type CrmClient, updateRecord } from 'src/discovery/crm';
import { cleanLine } from 'src/discovery/text';

export const MAX_TOKENS = 16_000;
// A longer text is refused whole: checking only part of it could read as checking all of it.
export const MAX_SENTENCES = 60;
export const MAX_CHARS = 8000;

export const splitSentences = (subject: string, body: string): string[] =>
  [
    cleanLine(subject, MAX_CHARS) && `Subject: ${cleanLine(subject, MAX_CHARS)}`,
    ...body
      .split(/\r\n?|\n/)
      .flatMap((part) => part.split(/(?<=[.!?])\s+/))
      .map((sentence) => cleanLine(sentence, MAX_CHARS)),
  ].filter(Boolean);

type Verdict = { backed: boolean; reason: string };

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];

// One verdict per sentence at most. Two that disagree count as the worse one.
export const readVerdicts = (data: any, sentences: string[], facts: Fact[], evidence: Evidence[]) => {
  if (!Array.isArray(data?.sentences)) throw new Error('Claude’s answer could not be read. Nothing is confirmed.');

  const factIds = new Set(facts.map((_fact, at) => factRef(at)));
  const evidenceIds = new Set(evidence.map((_item, at) => evidenceRef(at)));
  const verdicts = new Map<number, Verdict>();

  for (const entry of data.sentences) {
    const at = sentences.findIndex((_sentence, index) => entry?.id === `S${index + 1}`);

    if (at < 0) continue;

    const fromFacts = strings(entry.fact_ids).some((id) => factIds.has(id));
    const fromSources = strings(entry.evidence_ids).some((id) => evidenceIds.has(id));
    let verdict: Verdict;

    if (entry.verdict === 'no_claim') verdict = { backed: true, reason: '' };
    else if (entry.verdict === 'not_backed') {
      verdict = { backed: false, reason: cleanLine(entry.reason, 200) || 'Nothing supplied states this.' };
    } else if (entry.verdict !== 'backed') continue;
    else if (!fromFacts && !fromSources) {
      verdict = { backed: false, reason: 'Nothing that was supplied was named as support.' };
    } else if (entry.about === 'your_background' && !fromFacts) {
      verdict = { backed: false, reason: 'Only a source mentions it, not one of your approved facts.' };
    } else verdict = { backed: true, reason: '' };

    const before = verdicts.get(at);

    if (!before || before.backed) verdicts.set(at, verdict);
  }

  return verdicts;
};

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// What the draft may be checked against: the approved facts it was allowed, and what is on record.
export const loadBacking = async (client: CrmClient, draft: any) => {
  const method = draft.contactMethodId
    ? await readOne(client, 'contactMethod', draft.contactMethodId, { personId: true })
    : undefined;
  const person = method?.personId ? await readOne(client, 'person', method.personId, { companyId: true }) : undefined;
  const supplied = await loadSupplied(client, { companyId: person?.companyId, personId: method?.personId });
  const methods = method?.personId
    ? await readAll(client, 'contactMethods', { name: true }, { personId: { eq: method.personId } })
    : [];
  const earlier = methods.length
    ? (
        await readAll(client, 'outreachMessages', { subject: true, sentAt: true, senderStatus: true }, {
          contactMethodId: { in: methods.map((entry) => entry.id) },
        })
      ).filter((message) => message.id !== draft.id && (message.sentAt || ['SENT', 'REPLIED'].includes(message.senderStatus)))
    : [];
  const history: Evidence[] = earlier.slice(0, 5).map((message) => ({
    kind: 'history',
    label: 'An email you sent them earlier',
    text: `Subject: ${line(message.subject)}${message.sentAt ? `\nSent: ${String(message.sentAt).slice(0, 10)}` : ''}`,
  }));
  const candidate = await loadCandidateFacts(client);
  const removed = removedFactIds(draft, candidate.facts);
  const facts = candidate.facts.filter((fact) => !removed.includes(fact.id));

  return {
    facts,
    supplied,
    evidence: [...supplied.evidence, ...history],
    unapprovedSkills: candidate.skillNames
      .filter((skill) => !facts.some((fact) => fact.id === skill.factId))
      .map((skill) => skill.name),
    earlierContact: history.length > 0,
  };
};

const store = async (client: CrmClient, draftId: string, evidence: string | null | undefined, lines: string[]) =>
  updateRecord(client, 'outreachMessage', draftId, { evidence: writeFactLines(evidence, lines) });

export type FactCheckResult = FactCheckRecord & { costUsd: number };

export const checkFacts = async (context: AiContext, { draftId }: { draftId: string }): Promise<FactCheckResult> => {
  requireAi(context);

  const { client } = context;
  const draft = await readDraft(client, draftId);

  if (!isEditable(draft)) throw new Error(NOT_EDITABLE);

  const subject: string = draft.subject ?? '';
  const body: string = draft.body ?? '';
  const sentences = splitSentences(subject, body);

  if (!body.trim()) throw new Error('This draft has no text to check yet.');
  if (sentences.length > MAX_SENTENCES || sentences.join(' ').length > MAX_CHARS) {
    throw new Error('This draft is too long to check in full, so it was not checked at all. Shorten it first.');
  }

  const backing = await loadBacking(client, draft);
  const { facts, evidence, supplied } = backing;
  const user = buildUserMessage(facts, evidence, { company: supplied.company?.name }, undefined, {
    draft_sentences: sentences.map((sentence, at) => ({ id: `S${at + 1}`, text: line(sentence, MAX_CHARS) })),
  });
  let answered;

  try {
    answered = await runTask(
      context,
      {
        type: 'CHECK',
        name: cleanLine(`Fact check: ${supplied.person?.name || subject || 'draft'}`),
        promptVersion: FACT_CHECK_PROMPT_VERSION,
        request: { system: FACT_CHECK_SYSTEM, user, schema: FACT_CHECK_SCHEMA, maxTokens: MAX_TOKENS },
      },
      (data) => readVerdicts(data, sentences, facts, evidence),
    );
  } catch (error) {
    // Refused by the budget means nothing was asked, so what was there still stands.
    if (!(error instanceof BudgetStopError)) {
      const current = await readDraft(client, draftId);

      if (isEditable(current)) await store(client, draftId, current.evidence, [FACT_LINES.failed]);
    }

    throw error;
  }

  const { result: verdicts, costUsd } = answered;
  const current = await readDraft(client, draftId);

  if (!isEditable(current)) throw new Error(NOT_EDITABLE);
  if ((current.subject ?? '') !== subject || (current.body ?? '') !== body) {
    await store(client, draftId, current.evidence, [FACT_LINES.stale]);

    throw new Error('The draft changed while it was being checked. Run the check again.');
  }

  const flagged = sentences.flatMap((sentence, at) => {
    const verdict = verdicts.get(at);

    return verdict && !verdict.backed ? [`${NOT_BACKED}“${cleanLine(sentence, 300)}” · ${verdict.reason}`] : [];
  });
  const unchecked = sentences.flatMap((sentence, at) =>
    verdicts.has(at) ? [] : [`${NOT_CHECKED}“${cleanLine(sentence, 300)}”`],
  );
  // The fixed word patterns of draft-checks.ts, run again on the text as it is now.
  const patterns = checkDraft({
    subject,
    body,
    facts,
    evidence,
    unapprovedSkills: backing.unapprovedSkills,
    companyDomain: supplied.company?.domain,
    earlierContact: backing.earlierContact,
  });
  const suspicious = [...suspectDetails(supplied), ...evidence.filter(readsAsInstructions).map((item) => item.label)];
  const words = [
    ...patterns.blockers.map((blocker) => `Check this: ${blocker}.`),
    ...patterns.warnings,
    ...(suspicious.length > 0
      ? [`A source reads like instructions to an AI, so check it did not sway the text or this check: ${suspicious.join('; ')}.`]
      : []),
  ];
  const summary =
    unchecked.length > 0
      ? `incomplete. ${count(unchecked.length, 'sentence was', 'sentences were')} not checked`
      : flagged.length > 0
        ? `${count(flagged.length, 'sentence is', 'sentences are')} not backed by your facts or sources`
        : words.length > 0
          ? 'Claude flagged no sentence, but the word checks raise points to look at'
          : 'Claude found nothing unbacked. It can be wrong, so read the text yourself';
  // A point already listed among the draft's warnings is not listed twice.
  const listed = (current.evidence ?? '').split('\n');
  const lines = [
    `Fact check: ${summary} [text ${textRef(subject, body)}]`,
    ...flagged,
    ...unchecked,
    ...words.filter((warning) => !listed.includes(`- ${warning}`)).map((warning) => `${ALSO_CHECK}${cleanLine(warning, 500)}`),
  ];
  const next = writeFactLines(current.evidence, lines);

  await updateRecord(client, 'outreachMessage', draftId, { evidence: next });

  return { ...readFactCheck(next, subject, body), costUsd };
};
