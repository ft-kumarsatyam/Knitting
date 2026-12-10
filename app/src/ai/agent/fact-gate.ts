// The fact check for text that is not saved yet (an agent's draft), and for a saved draft
// without writing its result into it. The same prompt, the same sentence rules and the same
// word checks as src/ai/fact-check.ts; what differs is that nothing is stored here but the
// usage record, and that a flagged or unchecked sentence blocks.
import { loadBacking, MAX_CHARS, MAX_SENTENCES, MAX_TOKENS, readVerdicts, splitSentences } from 'src/ai/fact-check';
import { checkDraft } from 'src/ai/draft-checks';
import { line, readsAsInstructions, suspectDetails } from 'src/ai/evidence';
import { ALSO_CHECK, NOT_BACKED, NOT_CHECKED, textRef } from 'src/ai/fact-lines';
import { buildUserMessage, FACT_CHECK_PROMPT_VERSION, FACT_CHECK_SCHEMA, FACT_CHECK_SYSTEM } from 'src/ai/prompts';
import { type AiContext, requireAi, runTask } from 'src/ai/run-task';
import { cleanLine } from 'src/discovery/text';

export type TextAssessment = {
  // True when the text must not be saved or approved as it is.
  blocking: boolean;
  // Sentences Claude did not find backed, with why.
  flagged: string[];
  // Sentences Claude did not give a verdict for.
  unchecked: string[];
  // Fixed word patterns that block.
  blockers: string[];
  // Points to look at that do not block.
  warnings: string[];
  // The lines for a draft's "Check before approving" section, in the form fact-lines.ts reads.
  lines: string[];
  costUsd: number;
};

export class TextRefused extends Error {}

// How long one fact check may wait for Claude. Shorter than a model turn, so a run with a minute
// left can still afford one; the loop refuses a check that could not finish in the time left.
export const FACT_CHECK_TIMEOUT_MS = 60_000;

export const assessText = async (
  context: AiContext,
  { subject, body, draft, capUsd, reservationId }: { subject: string; body: string; capUsd?: number; reservationId?: string; draft: { id?: string; contactMethodId?: string; removedFactIds?: string | null; factsUsed?: string | null } },
): Promise<TextAssessment> => {
  requireAi(context);

  const sentences = splitSentences(subject, body);

  if (!body.trim()) throw new TextRefused('This draft has no text to check yet.');
  if (sentences.length > MAX_SENTENCES || sentences.join(' ').length > MAX_CHARS) {
    throw new TextRefused('This text is too long to check in full, so it was not checked at all. Shorten it first.');
  }

  const backing = await loadBacking(context.client, draft);
  const { facts, evidence, supplied } = backing;
  const user = buildUserMessage(facts, evidence, { company: supplied.company?.name }, undefined, {
    draft_sentences: sentences.map((sentence, at) => ({ id: `S${at + 1}`, text: line(sentence, MAX_CHARS) })),
  });
  const { result: verdicts, costUsd } = await runTask(
    context,
    {
      type: 'CHECK',
      name: cleanLine(`Agent fact check: ${supplied.person?.name || subject || 'draft'}`),
      promptVersion: FACT_CHECK_PROMPT_VERSION,
      request: { system: FACT_CHECK_SYSTEM, user, schema: FACT_CHECK_SCHEMA, maxTokens: MAX_TOKENS, timeoutMs: FACT_CHECK_TIMEOUT_MS },
      capUsd,
      reservationId,
    },
    (data) => readVerdicts(data, sentences, facts, evidence),
  );

  const flagged = sentences.flatMap((sentence, at) => {
    const verdict = verdicts.get(at);

    return verdict && !verdict.backed ? [`${NOT_BACKED}“${cleanLine(sentence, 300)}” · ${verdict.reason}`] : [];
  });
  const unchecked = sentences.flatMap((sentence, at) =>
    verdicts.has(at) ? [] : [`${NOT_CHECKED}“${cleanLine(sentence, 300)}”`],
  );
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
  const warnings = [
    ...patterns.warnings,
    ...(suspicious.length > 0
      ? [`A source reads like instructions to an AI, so check it did not sway the text or this check: ${suspicious.join('; ')}.`]
      : []),
  ];
  const blockers = patterns.blockers.map((blocker) => `Check this: ${blocker}.`);
  const words = [...blockers, ...warnings];
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const summary =
    unchecked.length > 0
      ? `incomplete. ${count(unchecked.length, 'sentence was', 'sentences were')} not checked`
      : flagged.length > 0
        ? `${count(flagged.length, 'sentence is', 'sentences are')} not backed by your facts or sources`
        : words.length > 0
          ? 'Claude flagged no sentence, but the word checks raise points to look at'
          : 'Claude found nothing unbacked. It can be wrong, so read the text yourself';

  return {
    blocking: flagged.length > 0 || unchecked.length > 0 || blockers.length > 0,
    flagged,
    unchecked,
    blockers,
    warnings,
    lines: [
      `Fact check: ${summary} [text ${textRef(subject, body)}]`,
      ...flagged,
      ...unchecked,
      ...words.map((word) => `${ALSO_CHECK}${cleanLine(word, 500)}`),
    ],
    costUsd,
  };
};

// What the agent is told when its text is not saved.
export const refusalText = (assessment: TextAssessment): string =>
  [
    'Not saved. The check found a problem with this text:',
    ...assessment.flagged,
    ...assessment.unchecked,
    ...assessment.blockers,
  ].join('\n');
