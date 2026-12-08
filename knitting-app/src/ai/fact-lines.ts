// Where the fact check's result lives: lines in the draft's "Evidence" text, under "Check before
// approving". The sender already shows that section beside Approve and Send. No imports: the
// screens read it too.
//
// A result carries a short reference of the text it was made for. Different text means out of
// date, whatever the line says. Nothing here ever says a draft "passed".

export const CHECK_HEADER = 'Check before approving:';

export const FACT_LINES = {
  notRun: 'Fact check: not run for this text.',
  stale: 'Fact check: out of date. The text changed after it ran. Run it again before you approve.',
  failed: 'Fact check: did not finish, so nothing is confirmed. Run it again.',
};

const SUMMARY = 'Fact check: ';
export const NOT_BACKED = 'Not backed: ';
export const NOT_CHECKED = 'Not checked: ';
export const ALSO_CHECK = 'Word check: ';
const OURS = [SUMMARY, NOT_BACKED, NOT_CHECKED, ALSO_CHECK];

// FNV-1a. It notices a change of text; it is not a security measure.
export const textRef = (subject: string, body: string): string => {
  const text = `${subject.replace(/[\r\n]+/g, ' ').trim()}\n${body.replace(/\r\n?/g, '\n').trim()}`;
  let hash = 0x811c9dc5;

  for (let at = 0; at < text.length; at += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193) >>> 0;
  }

  return hash.toString(16).padStart(8, '0');
};

const REF = /\s*\[text ([0-9a-f]{8})\]$/;

const split = (evidence: string | null | undefined) => {
  const lines = (evidence ?? '').split('\n');

  if (lines[0] !== CHECK_HEADER) return { items: [] as string[], rest: evidence ? lines : [] };

  let end = 1;

  while (end < lines.length && lines[end].startsWith('- ')) end += 1;

  return { items: lines.slice(1, end).map((line) => line.slice(2)), rest: lines.slice(end) };
};

const isOurs = (item: string) => OURS.some((prefix) => item.startsWith(prefix));

export type FactState = 'NONE' | 'NOT_RUN' | 'STALE' | 'FAILED' | 'INCOMPLETE' | 'FLAGGED' | 'CLEAR';

export type FactCheckRecord = { state: FactState; summary: string; details: string[] };

export const readFactCheck = (evidence: string | null | undefined, subject: string, body: string): FactCheckRecord => {
  const ours = split(evidence).items.filter(isOurs);
  const line = ours.find((item) => item.startsWith(SUMMARY));

  if (!line) return { state: 'NONE', summary: '', details: [] };
  if (line === FACT_LINES.notRun) return { state: 'NOT_RUN', summary: line, details: [] };
  if (line === FACT_LINES.stale) return { state: 'STALE', summary: line, details: [] };

  const ref = REF.exec(line)?.[1];
  const summary = line.replace(REF, '');
  const details = ours.filter((item) => item !== line);

  if (line === FACT_LINES.failed) return { state: 'FAILED', summary, details: [] };
  if (ref !== textRef(subject, body)) return { state: 'STALE', summary: FACT_LINES.stale, details: [] };
  if (summary.startsWith(`${SUMMARY}incomplete`)) return { state: 'INCOMPLETE', summary, details };

  return {
    state: summary.startsWith(`${SUMMARY}Claude found nothing unbacked`) && details.length === 0 ? 'CLEAR' : 'FLAGGED',
    summary,
    details,
  };
};

// Replaces the fact check lines, keeping every other line. They go after the first line of the
// section (the "written by AI" note) so that the sender, which shows ten, shows them.
export const writeFactLines = (evidence: string | null | undefined, lines: string[]): string => {
  const { items, rest } = split(evidence);
  const others = items.filter((item) => !isOurs(item));
  const aiNote = others.findIndex((item) => item.startsWith('This text was written by AI'));
  const at = aiNote + 1;
  const section = [...others.slice(0, at), ...lines, ...others.slice(at)];
  // Text that was already there must not run on into the section.
  const tail = rest[0]?.startsWith('- ') ? ['Notes on this draft:', ...rest] : rest;

  return [CHECK_HEADER, ...section.map((item) => `- ${item}`), ...tail].join('\n');
};

// The new "Evidence" text when a stored result no longer fits the draft, otherwise nothing.
export const staleEvidence = (
  evidence: string | null | undefined,
  subject: string,
  body: string,
): string | undefined => {
  const line = split(evidence).items.find((item) => item.startsWith(SUMMARY));

  // "Not run" and "did not finish" stay true whatever the text becomes.
  if (!line || Object.values(FACT_LINES).includes(line)) return undefined;
  if (REF.exec(line)?.[1] === textRef(subject, body)) return undefined;

  return writeFactLines(evidence, [FACT_LINES.stale]);
};
