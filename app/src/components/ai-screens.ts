// What the research and draft screens read and say. Pure, so it can be tested without a browser.
import { newestResearch } from 'src/ai/agent-note';
import { type AiStatus } from 'src/ai/api';
import { KEY_HELP } from 'src/ai/settings';
import { parseFacts } from 'src/ai/text-format';
import { SENDER_STATUS_DISPLAY } from 'src/components/review-and-send';

type QueryClient = { query: (selection: any) => Promise<any> };

export const RECOMMENDATIONS: Record<string, { word: string; glyph: string; tone: 'green' | 'turquoise' | 'gray' }> = {
  APPLY: { word: 'Apply', glyph: '✓', tone: 'green' },
  SPECULATIVE: { word: 'Speculative outreach', glyph: '➤', tone: 'turquoise' },
  SKIP: { word: 'Skip', glyph: '⊘', tone: 'gray' },
};

const BREAKDOWN = [
  ['roleScore', 'Role relevance', 30],
  ['skillsScore', 'Skills match', 25],
  ['companyScore', 'Company relevance', 20],
  ['hiringScore', 'Hiring signal', 15],
  ['contactScore', 'Contact relevance', 10],
] as const;

export type ResearchRecord = Record<string, any>;

export const fetchResearch = async (client: QueryClient, companyId: string): Promise<ResearchRecord | undefined> => {
  const result = await client.query({
    companyResearches: {
      // Agent notes are filtered out below, so more than one is read.
      __args: { filter: { companyId: { eq: companyId } }, orderBy: [{ researchedAt: 'DescNullsLast' }], first: 25 },
      totalCount: true,
      edges: {
        node: {
          id: true,
          summary: true,
          recommendation: true,
          score: true,
          roleScore: true,
          skillsScore: true,
          companyScore: true,
          hiringScore: true,
          contactScore: true,
          explanation: true,
          hiringSignals: true,
          technologySignals: true,
          unknowns: true,
          evidence: true,
          factsUsed: true,
          contactName: true,
          model: true,
          promptVersion: true,
          researchedAt: true,
          overrideScore: true,
          overrideReason: true,
          overriddenAt: true,
        },
      },
    },
  });

  return newestResearch((result?.companyResearches?.edges ?? []).map((edge: { node: ResearchRecord }) => edge.node));
};

const textLines = (value: string | null | undefined) => (value ?? '').split('\n').filter(Boolean);

export const describeResearch = (record: ResearchRecord) => {
  const explanation = textLines(record.explanation);
  const overridden = record.overrideScore !== null && record.overrideScore !== undefined;
  // An agent's note has no score at all. Showing it as "0 of 30" would read as a poor score.
  const scored = [record.score, ...BREAKDOWN.map(([field]) => record[field])].some((value) => value !== null && value !== undefined);

  return {
    scored: scored || overridden,
    score: overridden ? record.overrideScore : record.score,
    override: overridden
      ? `Overridden by you on ${String(record.overriddenAt).slice(0, 10)}: ${record.overrideReason}. ${
          typeof record.score === 'number' ? `Claude’s score was ${record.score}.` : 'There was no score from Claude.'
        }`
      : undefined,
    recommendation: RECOMMENDATIONS[record.recommendation],
    breakdown: BREAKDOWN.map(([field, label, of]) => ({
      label,
      points: record[field] === null || record[field] === undefined ? 'Not scored' : `${record[field]} of ${of}`,
      reason: explanation.find((line) => line.startsWith(`${label} `))?.split(': ').slice(1).join(': ') ?? '',
    })),
    why: explanation.find((line) => line.startsWith('Recommendation: ')),
    summary: record.summary ?? '',
    hiringSignals: textLines(record.hiringSignals),
    technologySignals: textLines(record.technologySignals),
    unknowns: textLines(record.unknowns),
    evidence: textLines(record.evidence),
    facts: parseFacts(record.factsUsed),
    footer: [record.model, `prompt ${record.promptVersion}`, String(record.researchedAt ?? '').slice(0, 10)]
      .filter(Boolean)
      .join(' · '),
  };
};

export type ResearchDisplay = ReturnType<typeof describeResearch>;

const money = (value: number) => `$${value.toFixed(2)}`;

export const describeAiStatus = (status: AiStatus) => ({
  spend: `AI spend this month: ${money(status.spentUsd)} (estimate). Alert at $${status.softAlertUsd}, stops at $${status.hardStopUsd}.`,
  warning: status.stopped
    ? 'The AI budget stop is reached. New AI tasks are paused until next month or until you raise it in the app settings.'
    : status.alert
      ? `AI spending has passed your alert of $${status.softAlertUsd}.`
      : undefined,
  // Why Claude cannot be asked right now, if it cannot.
  blocked: !status.hasKey ? KEY_HELP : status.problem ? status.problem : status.stopped ? 'The AI budget stop is reached.' : undefined,
});

export type EditorDraft = {
  id: string;
  subject: string;
  body: string;
  senderStatus: string;
  draftVersion: number;
  factsUsed: string;
  evidence: string;
  model: string;
  promptVersion: string;
  contactMethodId?: string;
  to: string;
};

export const fetchEditorDraft = async (client: QueryClient, draftId: string): Promise<EditorDraft | undefined> => {
  const result = await client.query({
    outreachMessage: {
      __args: { filter: { id: { eq: draftId } } },
      id: true,
      subject: true,
      body: true,
      senderStatus: true,
      draftVersion: true,
      factsUsed: true,
      evidence: true,
      model: true,
      promptVersion: true,
      contactMethodId: true,
    },
  });
  const record = result?.outreachMessage;

  if (!record) return undefined;

  let to = 'No contact method chosen. Add one in the fields below.';

  if (record.contactMethodId) {
    const method = (
      await client.query({
        contactMethod: { __args: { filter: { id: { eq: record.contactMethodId } } }, name: true, verificationState: true },
      })
    )?.contactMethod;

    if (method) {
      const state = String(method.verificationState ?? 'UNVERIFIED').toLowerCase().replace(/_/g, ' ');

      to = `${method.name} · ${state[0].toUpperCase()}${state.slice(1)}`;
    }
  }

  return {
    id: record.id,
    subject: record.subject ?? '',
    body: record.body ?? '',
    senderStatus: record.senderStatus ?? 'DRAFT',
    draftVersion: record.draftVersion ?? 1,
    factsUsed: record.factsUsed ?? '',
    evidence: record.evidence ?? '',
    model: record.model ?? '',
    promptVersion: record.promptVersion ?? '',
    contactMethodId: record.contactMethodId ?? undefined,
    to,
  };
};

export const statusWord = (status: string) => SENDER_STATUS_DISPLAY[status]?.word ?? status;

// Zero-width and text-reordering characters, shown in place as the sender does.
const HIDDEN = /[­؜​-‏‪-‮⁠-⁤⁦-⁩﻿]|\uDB40[\uDC00-\uDC7F]/g;

export const markHidden = (text: string) =>
  text.replace(HIDDEN, (character) => `⟨U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}⟩`);

export const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

export const DRAFT_TEXT = {
  approved: 'Approved in the sender. Saving changes withdraws that approval.',
  removeNote: 'Removing a fact does not change the text. Redraft, or edit the body yourself.',
  replaceNote: 'This replaces the subject and body of this draft.',
  saveFirst: 'Save or discard your changes before redrafting.',
};
