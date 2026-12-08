// Matching skills, roles and levels in text by fixed patterns. No AI: job text is only searched,
// so nothing written in it can steer a score.
// Changing a pattern changes scores: raise the rules versions in job-fit.ts and company-priority.ts.
import { type Candidate, type JobRecord, type SkillRecord } from 'src/ai/scoring/types';

// [name, pattern, case matters]
const VOCABULARY: [string, string, boolean?][] = [
  ['TypeScript', 'typescript'], ['JavaScript', 'javascript'], ['Python', 'python'], ['SQL', 'sql'],
  ['Go', 'golang|Golang'], ['Java', 'java'], ['Rust', 'Rust', true], ['Ruby', 'ruby|rails'],
  ['React', 'React(?:\\.js|JS)?|react\\.js|reactjs', true], ['Next.js', 'next\\.js|nextjs'], ['Vue', 'vue(?:\\.js)?'],
  ['Node.js', 'node\\.js|nodejs'], ['Express.js', 'express\\.js|expressjs'], ['NestJS', 'nest\\.?js'],
  ['FastAPI', 'fastapi'], ['Django', 'django'], ['GraphQL', 'graphql'], ['REST APIs', 'restful(?: apis?)?|rest apis?'],
  ['PostgreSQL', 'postgres(?:ql)?'], ['MySQL', 'mysql'], ['MongoDB', 'mongo(?:db)?'], ['Redis', 'redis'],
  ['Kafka', 'kafka'], ['ETL', 'etl|data pipelines?'], ['WebSockets', 'web ?sockets?|socket\\.io'], ['WebRTC', 'webrtc'],
  ['AWS', 'aws|amazon web services'], ['GCP', 'gcp|google cloud'], ['Azure', 'azure'], ['Docker', 'docker'],
  ['Kubernetes', 'kubernetes|k8s'], ['Terraform', 'terraform'], ['CI/CD', 'ci/cd|github actions'],
  ['RAG', 'RAG|retrieval[- ]augmented', true], ['LLM application development', 'llms?|LLMs?|large language models?'],
  ['AI agents and agentic workflows', 'ai agents?|agentic'], ['LangGraph', 'langgraph'], ['LangChain', 'langchain'],
  ['PyTorch', 'pytorch'], ['TensorFlow', 'tensorflow'],
];

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const bounded = (pattern: string, exact = false) =>
  new RegExp(`(?<![A-Za-z0-9])(?:${pattern})(?![A-Za-z0-9+#])`, exact ? '' : 'i');

export type Term = { name: string; pattern: RegExp };

// One spelling per skill, so "Postgres" on a job and "PostgreSQL" on the profile are the same.
// Only a whole name counts: "Python for AI" is not "Python".
export const canonical = (value: string) => {
  const name = value.trim().replace(/\s+/g, ' ');
  const known = VOCABULARY.find(
    ([label, pattern]) => label.toLowerCase() === name.toLowerCase() || new RegExp(`^(?:${pattern})$`, 'i').test(name),
  );

  return known ? known[0] : name;
};

// The fixed list, plus every skill name on file (approved or not) and the job's own skill list,
// so a requirement outside the list is still seen. Seeing a requirement gives no credit.
export const buildTerms = (skills: SkillRecord[], jobs: JobRecord[]): Term[] => {
  const terms: Term[] = VOCABULARY.map(([name, pattern, exact]) => ({ name, pattern: bounded(pattern, exact) }));
  const extra = [...skills.map((skill) => skill.name), ...jobs.flatMap((job) => job.skills ?? [])];

  for (const raw of extra) {
    const name = canonical(raw ?? '');

    if (name && !terms.some((term) => term.name.toLowerCase() === name.toLowerCase())) {
      terms.push({ name, pattern: bounded(escape(name)) });
    }
  }

  return terms;
};

export const termsIn = (text: string, terms: Term[]) =>
  terms.filter((term) => term.pattern.test(text)).map((term) => term.name);

const PREFERRED = /nice[- ]to[- ]have|good[- ]to[- ]have|\bpreferred\b|\ba plus\b|^\W*bonus\b/i;
const OTHER_HEADING = /requirements|required|must[- ]have|qualifications|what you.ll (?:need|do)|you have|responsibilities|about|benefits/i;

// Skills under a "nice to have" heading, or in a sentence saying so, are preferred. The rest are required.
export const requirements = (job: JobRecord, terms: Term[]) => {
  const required = new Set<string>();
  const preferred = new Set<string>();
  let optional = false;

  for (const line of (job.description ?? '').split('\n')) {
    const heading = line.trim().length < 60;

    if (heading && PREFERRED.test(line)) optional = true;
    else if (heading && OTHER_HEADING.test(line)) optional = false;

    for (const sentence of line.split(/(?<=[.!?;])\s+/)) {
      const found = termsIn(sentence, terms);

      for (const name of found) (optional || PREFERRED.test(sentence) ? preferred : required).add(name);
    }
  }

  // The job's own skill list: required, unless the description calls it preferred.
  for (const raw of job.skills ?? []) {
    const name = canonical(raw ?? '');
    const term = name && terms.find((entry) => entry.name.toLowerCase() === name.toLowerCase());

    if (term && !preferred.has(term.name)) required.add(term.name);
  }

  return {
    required: [...required].sort(),
    preferred: [...preferred].filter((name) => !required.has(name)).sort(),
  };
};

const COUNTED_LEVELS = new Set(['WORKING_KNOWLEDGE', 'PROFICIENT', 'ADVANCED']);

// Blueprint 6.2 and 6.4: only approved skills at working knowledge or above count.
export const approvedSkills = (candidate: Pick<Candidate, 'skills'>) =>
  new Set(
    candidate.skills
      .filter(
        (skill) =>
          skill.approvedForOutreach === true &&
          skill.showOnProfile !== false &&
          skill.isLearning !== true &&
          COUNTED_LEVELS.has(skill.level ?? ''),
      )
      .map((skill) => canonical(skill.name ?? '').toLowerCase())
      .filter(Boolean),
  );

export const ROLE_NAMES: Record<string, string> = {
  BACKEND: 'Backend Engineer',
  SOFTWARE: 'Software Engineer',
  FULL_STACK: 'Full Stack Engineer',
  AI: 'GenAI / AI Engineer',
};

export const rolesIn = (title: string): string[] => {
  if (!/engineer|developer/i.test(title)) return [];

  return [
    /back[- ]?end/i.test(title) && 'BACKEND',
    /software (?:engineer|developer)/i.test(title) && 'SOFTWARE',
    /full[- ]?stack/i.test(title) && 'FULL_STACK',
    /\b(?:ai|genai|gen ai|llm)\b/i.test(title) && 'AI',
  ].filter((role): role is string => Boolean(role));
};

const LEVELS: [string, RegExp][] = [
  ['intern', /\bintern(?:ship)?\b/i],
  ['junior', /\b(?:junior|jr|entry[- ]level|graduate)\b/i],
  ['mid level', /\b(?:mid|intermediate)(?:[- ]level)?\b/i],
  ['senior', /\b(?:senior|sr)\b/i],
  ['staff or lead', /\b(?:staff|principal|lead)\b/i],
];

export const levelsIn = (text: string) => LEVELS.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
