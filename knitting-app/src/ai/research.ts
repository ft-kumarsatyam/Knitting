// Company research and the lead score (master plan 6.6). The model proposes; this file decides
// what is kept: a claim or score that cites nothing it was given is dropped, and the total is
// added up here.
import { createHash } from 'node:crypto';

import { AI_MODEL } from 'src/ai/cost';
import { readAll, readOne } from 'src/ai/crm';
import { describeEvidence, type Evidence, loadEvidence, readsAsInstructions, suspectDetails } from 'src/ai/evidence';
import { type Fact, loadCandidateFacts } from 'src/ai/facts';
import {
  buildUserMessage,
  evidenceRef,
  factRef,
  RESEARCH_PROMPT_VERSION,
  RESEARCH_SCHEMA,
  RESEARCH_SYSTEM,
  SCORE_WEIGHTS,
} from 'src/ai/prompts';
import { type AiContext, requireAi, runTask } from 'src/ai/run-task';
import { formatFacts } from 'src/ai/text-format';
import { createRecord, updateRecord } from 'src/discovery/crm';
import { cleanBlock, cleanLine } from 'src/discovery/text';

export type Dimension = keyof typeof SCORE_WEIGHTS;

export const DIMENSION_LABELS: Record<Dimension, string> = {
  role: 'Role relevance',
  skills: 'Skills match',
  company: 'Company relevance',
  hiring: 'Hiring signal',
  contact: 'Contact relevance',
};

export const NO_EVIDENCE = 'Unknown: no evidence';
const MAX_TOKENS = 16_000;

const unreadable = () => new Error('Claude’s answer could not be read. Nothing was saved.');
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];

type Assessment = {
  summary: string;
  // Absent when nothing in the answer was backed by what was given.
  recommendation?: 'APPLY' | 'SPECULATIVE' | 'SKIP';
  recommendationReason: string;
  points: Record<Dimension, number>;
  reasons: Record<Dimension, string>;
  hiringSignals: string[];
  technologySignals: string[];
  unknowns: string[];
  citedFacts: Set<number>;
  suspicious: Set<number>;
};

export const readAssessment = (data: any, facts: Fact[], evidence: Evidence[]): Assessment => {
  if (!data || typeof data !== 'object' || typeof data.summary !== 'string' || !data.scores) throw unreadable();

  const factIndex = new Map(facts.map((_fact, index) => [factRef(index), index]));
  const evidenceIndex = new Map(evidence.map((_item, index) => [evidenceRef(index), index]));
  const cited = (value: unknown, index: Map<string, number>) =>
    strings(value).flatMap((ref) => (index.has(ref) ? [index.get(ref)!] : []));

  const points = {} as Record<Dimension, number>;
  const reasons = {} as Record<Dimension, string>;
  const citedFacts = new Set<number>();

  for (const dimension of Object.keys(SCORE_WEIGHTS) as Dimension[]) {
    const entry = data.scores[dimension];

    if (!entry || !Number.isFinite(entry.points)) throw unreadable();

    const supporting = cited(entry.evidence_ids, evidenceIndex);
    const supportingFacts = cited(entry.fact_ids, factIndex);
    const isBacked =
      supporting.length > 0 &&
      (dimension !== 'skills' || supportingFacts.length > 0) &&
      (dimension !== 'contact' || supporting.some((at) => evidence[at].kind === 'contact'));

    points[dimension] = isBacked ? Math.min(Math.max(Math.round(entry.points), 0), SCORE_WEIGHTS[dimension]) : 0;
    reasons[dimension] = isBacked
      ? `${cleanLine(entry.reason, 400)} (${supporting.map((at) => evidence[at].label).join('; ')})`
      : NO_EVIDENCE;

    if (isBacked) supportingFacts.forEach((at) => citedFacts.add(at));
  }

  const signals = (value: unknown) =>
    (Array.isArray(value) ? value : []).slice(0, 12).flatMap((signal: any) => {
      const supporting = cited(signal?.evidence_ids, evidenceIndex);
      const text = cleanLine(signal?.text, 300);

      return text && supporting.length > 0 ? [`${text} (${supporting.map((at) => evidence[at].label).join('; ')})`] : [];
    });

  const choices: Record<string, Assessment['recommendation']> = { apply: 'APPLY', speculative: 'SPECULATIVE', skip: 'SKIP' };
  let recommendation: Assessment['recommendation'] = choices[data.recommendation];

  if (!recommendation) throw unreadable();

  let recommendationReason = cleanLine(data.recommendation_reason, 500);

  // No vacancy is ever assumed.
  if (recommendation === 'APPLY' && !evidence.some((item) => item.kind === 'job')) {
    recommendation = 'SPECULATIVE';
    recommendationReason = 'No open job is on record, so this is not an application.';
  }

  if (Object.values(reasons).every((reason) => reason === NO_EVIDENCE)) {
    recommendation = undefined;
    recommendationReason = 'Nothing in Claude’s answer was backed by the evidence.';
  }

  return {
    summary: cleanBlock(data.summary, 1500),
    recommendation,
    recommendationReason,
    points,
    reasons,
    hiringSignals: signals(data.hiring_signals),
    technologySignals: signals(data.technology_signals),
    unknowns: strings(data.unknowns).slice(0, 12).map((item) => cleanLine(item, 300)).filter(Boolean),
    citedFacts,
    suspicious: new Set([
      ...cited(data.suspicious_evidence_ids, evidenceIndex),
      ...evidence.flatMap((item, at) => (readsAsInstructions(item) ? [at] : [])),
    ]),
  };
};

const RECOMMENDATION_WORDS = { APPLY: 'Apply', SPECULATIVE: 'Speculative outreach', SKIP: 'Skip' };

export type ResearchInput = { companyId: string; personId?: string; pastedNote?: string; pastedLink?: string };

export type ResearchResult = { researchId: string; reused: boolean; costUsd: number };

export const runResearch = async (context: AiContext, input: ResearchInput): Promise<ResearchResult> => {
  requireAi(context);

  const { client } = context;
  const subject = await loadEvidence(client, {
    companyId: input.companyId,
    personId: input.personId,
    pasted: { note: input.pastedNote, link: input.pastedLink },
  });

  if (!subject.company) throw new Error('That company was not found.');
  if (subject.person && subject.person.companyId !== subject.company.id) {
    throw new Error('That person is not recorded at this company.');
  }

  const { facts } = await loadCandidateFacts(client);
  const user = buildUserMessage(facts, subject.evidence, { company: subject.company.name });
  const inputHash = createHash('sha256').update(`${RESEARCH_PROMPT_VERSION}\n${AI_MODEL}\n${user}`).digest('hex');
  const [same] = await readAll(client, 'companyResearches', { inputHash: true }, {
    and: [{ companyId: { eq: subject.company.id } }, { inputHash: { eq: inputHash } }],
  });

  // Nothing changed since an earlier run, so it is shown again instead of paid for again.
  if (same) return { researchId: same.id, reused: true, costUsd: 0 };

  const { result, model, costUsd } = await runTask(
    context,
    {
      type: 'RESEARCH',
      name: cleanLine(`Research: ${subject.company.name}`),
      promptVersion: RESEARCH_PROMPT_VERSION,
      request: { system: RESEARCH_SYSTEM, user, schema: RESEARCH_SCHEMA, maxTokens: MAX_TOKENS },
    },
    (data) => readAssessment(data, facts, subject.evidence),
  );
  const dimensions = Object.keys(SCORE_WEIGHTS) as Dimension[];
  const suspicious = [
    ...suspectDetails(subject),
    ...[...result.suspicious].map((at) => subject.evidence[at].label),
  ].map((label) => `- ${label}`);
  const now = context.now().toISOString();
  const researchId = await createRecord(client, 'companyResearch', {
    name: cleanLine(`${subject.company.name} · ${now.slice(0, 10)}`),
    companyId: subject.company.id,
    summary: result.summary,
    ...(result.recommendation ? { recommendation: result.recommendation } : {}),
    score: dimensions.reduce((total, dimension) => total + result.points[dimension], 0),
    roleScore: result.points.role,
    skillsScore: result.points.skills,
    companyScore: result.points.company,
    hiringScore: result.points.hiring,
    contactScore: result.points.contact,
    explanation: [
      `Recommendation: ${result.recommendation ? RECOMMENDATION_WORDS[result.recommendation] : 'none'}. ${result.recommendationReason}`.trim(),
      ...dimensions.map(
        (dimension) =>
          `${DIMENSION_LABELS[dimension]} ${result.points[dimension]} of ${SCORE_WEIGHTS[dimension]}: ${result.reasons[dimension]}`,
      ),
    ].join('\n'),
    hiringSignals: result.hiringSignals.join('\n'),
    technologySignals: result.technologySignals.join('\n'),
    unknowns: result.unknowns.join('\n'),
    evidence: [
      suspicious.length > 0 &&
        `Check these sources. They contain text that reads like instructions to an AI; it was treated as data:\n${suspicious.join('\n')}`,
      ...subject.evidence.map((item) => `- ${describeEvidence(item)}`),
    ]
      .filter(Boolean)
      .join('\n'),
    factsUsed: formatFacts({
      used: facts.filter((_fact, at) => result.citedFacts.has(at)).map((fact) => fact.text),
      offered: facts.filter((_fact, at) => !result.citedFacts.has(at)).map((fact) => fact.text),
      removed: [],
    }),
    contactName: subject.person?.name ?? '',
    pastedNote: cleanBlock(input.pastedNote, 6000),
    pastedLink: cleanLine(input.pastedLink, 500),
    inputHash,
    model,
    promptVersion: RESEARCH_PROMPT_VERSION,
    researchedAt: now,
  });

  return { researchId, reused: false, costUsd };
};

// Works without a key: the owner's judgement does not need Claude.
export const overrideScore = async (
  context: Pick<AiContext, 'client' | 'now'>,
  { researchId, score, reason }: { researchId: string; score: number; reason: string },
) => {
  const why = cleanLine(reason, 500);

  if (!Number.isInteger(score) || score < 0 || score > 100) throw new Error('The score is a whole number from 0 to 100.');
  if (!why) throw new Error('Say why you are changing the score.');

  const research = await readOne(context.client, 'companyResearch', researchId, {
    score: true,
    overrideScore: true,
    overrideHistory: true,
  });

  if (!research) throw new Error('That research was not found.');

  const at = context.now().toISOString();
  const before = research.overrideScore ?? research.score ?? 'no score';

  await updateRecord(context.client, 'companyResearch', research.id, {
    overrideScore: score,
    overrideReason: why,
    overriddenAt: at,
    overrideHistory: [research.overrideHistory, `${at} · ${before} to ${score} · ${why}`].filter(Boolean).join('\n'),
  });

  return { researchId: research.id };
};
