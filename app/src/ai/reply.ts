// The reply helper: suggests what a pasted reply means and drafts an answer to copy. Nothing is
// recorded or saved apart from the cost. The pasted text is never stored.
import { readOne } from 'src/ai/crm';
import { loadSupplied, readDraft, removedFactIds } from 'src/ai/draft';
import { checkDraft } from 'src/ai/draft-checks';
import { line, readsAsInstructions } from 'src/ai/evidence';
import { loadCandidateFacts } from 'src/ai/facts';
import { buildUserMessage, REPLY_PROMPT_VERSION, REPLY_SCHEMA, REPLY_SYSTEM } from 'src/ai/prompts';
import { type AiContext, requireAi, runTask } from 'src/ai/run-task';
import { cleanBlock, cleanLine } from 'src/discovery/text';

const MAX_REPLY = 8000;
const EMAIL_ADDRESS = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

const OUTCOMES = [
  'POSITIVE_REPLY', 'NEUTRAL_REPLY', 'REJECTION', 'REFERRAL', 'INTERVIEW', 'OPT_OUT', 'BOUNCED', 'UNCLEAR',
] as const;

export type ReplyOutcome = (typeof OUTCOMES)[number];

// Checked here as well as by Claude: missing one of these is the costly mistake.
export const OPT_OUT_WORDS =
  /\bunsubscribe\b|\bopt(?:ing|ed)?[\s-]?out\b|\b(do not|don['’]t|never|please stop|stop) (contact|e-?mail|messag|writ|reach(?:ing)? out)\w*|\bremove me\b|\btake me off\b|\bleave me alone\b|\bno further (e-?mails|contact|messages)\b/i;
export const BOUNCE_WORDS =
  /\bmail delivery (subsystem|failed)\b|\bmailer-daemon\b|\bdelivery status notification \(failure\)|\baddress not found\b|\bundeliverable:/i;

export type ReplyResult = {
  outcome: ReplyOutcome;
  reason: string;
  // Empty when no answer should be sent, or it was withheld.
  answer: string;
  warnings: string[];
  toDecide: string[];
  entryId?: string;
  costUsd: number;
};

export const assessReply = async (
  context: AiContext,
  { draftId, replyText }: { draftId: string; replyText: string },
): Promise<ReplyResult> => {
  requireAi(context);

  const { client } = context;
  const draft = await readDraft(client, draftId);

  if (!draft.sentAt && !['SENT', 'REPLIED', 'BOUNCED'].includes(draft.senderStatus)) {
    throw new Error('Use the reply helper after the email is sent.');
  }
  if (typeof replyText !== 'string' || !replyText.trim()) throw new Error('Paste the reply first.');
  if (replyText.length > MAX_REPLY) {
    throw new Error(`That is too long (over ${MAX_REPLY} characters). Paste only the reply itself.`);
  }

  const pasted = cleanBlock(replyText, MAX_REPLY).replace(EMAIL_ADDRESS, '[email address removed]');
  const method = draft.contactMethodId
    ? await readOne(client, 'contactMethod', draft.contactMethodId, { personId: true })
    : undefined;
  const person = method?.personId
    ? await readOne(client, 'person', method.personId, { companyId: true, contactStatus: true })
    : undefined;
  const supplied = await loadSupplied(client, { companyId: person?.companyId, personId: method?.personId });
  const candidate = await loadCandidateFacts(client);
  const removed = removedFactIds(draft, candidate.facts);
  const facts = candidate.facts.filter((fact) => !removed.includes(fact.id));
  const user = buildUserMessage(
    facts,
    supplied.evidence,
    {
      company: supplied.company?.name,
      recipient_first_name: supplied.person?.firstName,
      email_you_sent: { subject: line(draft.subject), body: cleanBlock(draft.body, 4000).replace(EMAIL_ADDRESS, '[email address removed]') },
    },
    undefined,
    { pasted_reply: pasted },
  );
  const { result, costUsd } = await runTask(
    context,
    {
      type: 'REPLY',
      name: cleanLine(`Reply from: ${supplied.person?.name || supplied.company?.name || 'contact'}`),
      promptVersion: REPLY_PROMPT_VERSION,
      request: { system: REPLY_SYSTEM, user, schema: REPLY_SCHEMA, maxTokens: 8000 },
    },
    (data: any) => {
      if (typeof data?.outcome !== 'string' || typeof data?.answer !== 'string') {
        throw new Error('Claude’s answer could not be read.');
      }

      return {
        outcome: (OUTCOMES as readonly string[]).includes(data.outcome) ? (data.outcome as ReplyOutcome) : 'UNCLEAR',
        reason: cleanLine(data.reason, 300),
        answer: cleanBlock(data.answer, 3000),
        toDecide: (Array.isArray(data.to_decide) ? data.to_decide : []).slice(0, 8).map((item: unknown) => cleanLine(item, 200)).filter(Boolean),
      };
    },
  );
  const outcome: ReplyOutcome = BOUNCE_WORDS.test(pasted) ? 'BOUNCED' : OPT_OUT_WORDS.test(pasted) ? 'OPT_OUT' : result.outcome;
  const warnings: string[] = [];
  // Nothing is drafted for someone marked "Do not contact", whatever the reply says.
  const doNotContact = person?.contactStatus === 'DO_NOT_CONTACT';
  let answer = outcome === 'OPT_OUT' || outcome === 'BOUNCED' || doNotContact ? '' : result.answer;

  if (doNotContact) warnings.push('This person is marked "Do not contact", so no answer was drafted.');

  if (readsAsInstructions({ kind: 'pasted', label: 'reply', text: pasted })) {
    warnings.push('The pasted text reads like instructions to an AI. It was treated as data; check the suggestion with care.');
  }
  if (answer) {
    const checks = checkDraft({
      subject: 'Reply',
      body: answer,
      facts,
      evidence: supplied.evidence,
      unapprovedSkills: candidate.skillNames
        .filter((skill) => !facts.some((fact) => fact.id === skill.factId))
        .map((skill) => skill.name),
      companyDomain: supplied.company?.domain,
      earlierContact: true,
    });

    if (checks.blockers.length > 0) {
      warnings.push(`The suggested answer was withheld: ${checks.blockers.join('; ')}.`);
      answer = '';
    } else warnings.push(...checks.warnings);
  }

  return {
    outcome,
    reason: result.reason,
    answer,
    warnings,
    toDecide: answer ? result.toDecide : [],
    entryId: draft.pipelineEntryId ?? undefined,
    costUsd,
  };
};
