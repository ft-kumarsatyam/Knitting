// The interview briefing, from the company's research sources and the approved facts. A point
// that cites nothing it was given is dropped.
import { newestResearch } from 'src/ai/agent-note';
import { readAll } from 'src/ai/crm';
import { loadSupplied } from 'src/ai/draft';
import { block, type Evidence, readsAsInstructions } from 'src/ai/evidence';
import { type Fact, loadCandidateFacts } from 'src/ai/facts';
import {
  buildUserMessage,
  evidenceRef,
  factRef,
  INTERVIEW_PROMPT_VERSION,
  INTERVIEW_SCHEMA,
  INTERVIEW_SYSTEM,
} from 'src/ai/prompts';
import { type AiContext, requireAi, runTask } from 'src/ai/run-task';
import { updateRecord } from 'src/discovery/crm';
import { cleanLine } from 'src/discovery/text';

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];

const compose = (data: any, facts: Fact[], evidence: Evidence[]): string => {
  if (!Array.isArray(data?.about_them) || !Array.isArray(data?.to_mention)) {
    throw new Error('Claude’s answer could not be read. Nothing was saved.');
  }

  const points = (value: unknown, backing: (entry: any) => string | undefined) =>
    (Array.isArray(value) ? value : []).slice(0, 8).flatMap((entry: any) => {
      const text = cleanLine(entry?.text, 300);
      const support = backing(entry);

      return text && support ? [`${text} (${support})`] : [];
    });
  const sourced = (value: unknown) =>
    points(value, (entry) =>
      evidence
        .filter((_item, at) => strings(entry?.evidence_ids).includes(evidenceRef(at)))
        .map((item) => item.label)
        .join('; '),
    );
  const mine = points(data.to_mention, (entry) => {
    const used = facts.filter((_fact, at) => strings(entry?.fact_ids).includes(factRef(at)));

    return used.length ? `your fact: ${used.map((fact) => fact.text).join('; ')}` : undefined;
  });
  const plain = (value: unknown) => strings(value).slice(0, 8).map((item) => cleanLine(item, 300)).filter(Boolean);
  const section = (title: string, items: string[]) =>
    `${title}\n${items.length ? items.map((item) => `- ${item}`).join('\n') : '- Nothing in your records supports a point here.'}`;

  return [
    section('About them', sourced(data.about_them)),
    section('The role', sourced(data.the_role)),
    section('They may ask about (a guess from the sources)', sourced(data.likely_topics)),
    section('Worth mentioning about you', mine),
    section('Questions you could ask', plain(data.questions_to_ask)),
    section('Not known', plain(data.unknowns)),
  ].join('\n\n');
};

export const briefInterview = async (context: AiContext, { companyId }: { companyId: string }) => {
  requireAi(context);

  const { client } = context;
  // The owner's own research, never an agent note.
  const research = newestResearch(
    await readAll(client, 'companyResearches', { summary: true, researchedAt: true, promptVersion: true }, { companyId: { eq: companyId } }),
  );

  if (!research) throw new Error('Research this company first, on its Knitting tab. The briefing is built from that.');

  const supplied = await loadSupplied(client, { companyId });
  const { facts } = await loadCandidateFacts(client);
  const user = buildUserMessage(facts, supplied.evidence, { company: supplied.company?.name }, undefined, {
    // Claude's own earlier reading, given for orientation. It has no id, so nothing can cite it.
    earlier_summary: block(research.summary, 1500),
  });
  const { result, costUsd } = await runTask(
    context,
    {
      type: 'INTERVIEW',
      name: cleanLine(`Interview briefing: ${supplied.company?.name ?? 'company'}`),
      promptVersion: INTERVIEW_PROMPT_VERSION,
      request: { system: INTERVIEW_SYSTEM, user, schema: INTERVIEW_SCHEMA, maxTokens: 16_000 },
    },
    (data) => compose(data, facts, supplied.evidence),
  );
  const suspicious = supplied.evidence.filter(readsAsInstructions).map((item) => item.label);
  const briefing = [
    'Written by AI from your records. Check anything you plan to say.',
    suspicious.length > 0 &&
      `Check these sources. They contain text that reads like instructions to an AI; it was treated as data: ${suspicious.join('; ')}.`,
    result,
  ]
    .filter(Boolean)
    .join('\n\n');

  await updateRecord(client, 'companyResearch', research.id, {
    interviewBriefing: briefing,
    briefedAt: context.now().toISOString(),
  });

  return { briefing, costUsd };
};
