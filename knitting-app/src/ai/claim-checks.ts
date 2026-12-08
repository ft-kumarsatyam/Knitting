// Warnings about claims that no approved fact or source states. These are fixed word patterns:
// they know common phrasings only, and cannot tell whether a sentence is true. A draft with no
// warning may still contain an invented claim, which is why every AI draft says so (AI_NOTE).
import { type Evidence } from 'src/ai/evidence';
import { type Fact } from 'src/ai/facts';

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const unique = (items: string[]) => [...new Set(items)];
const listed = (items: string[]) => unique(items).slice(0, 5).join(', ');

// Employers and places of study.
const NAME_WORD = String.raw`[A-Z][A-Za-z0-9&'’-]*(?:\.[A-Za-z0-9]+)*`;
const NAME = String.raw`(${NAME_WORD}(?: (?:(?:of|&) )?(?!I\b)${NAME_WORD})*)`;
const ROLE = String.raw`(?:[\w/+.-]+ ){0,3}?(?:developer|engineer|programmer|intern|consultant|lead|analyst|manager|architect|student)`;
const EMPLOYER_CLAIMS = [
  String.raw`\bI(?:['’]ve| have| had)?(?: (?:previously|also|recently|most recently|currently|now|then))* (?:work|worked|been working|interned|studied|served|consulted)(?: as [^.,;\n]{1,40}?)?(?: (?:full[- ]time|remotely))? (?:at|for) (?:the )?${NAME}`,
  String.raw`\bI(?: am|['’]m| was| have been|['’]ve been)(?: (?:currently|previously|recently|now))? (?:a|an|the) ${ROLE} at ${NAME}`,
  String.raw`\b[Aa]s (?:a|an|the) ${ROLE} at ${NAME}, I\b`,
  String.raw`\b[Mm]y (?:time|role|work|job|experience|internship|years|stint|position) at ${NAME}`,
  String.raw`\b(?:[Ww]hile|[Ww]hen|[Ss]ince)(?: I was)?(?: working| interning)? at ${NAME}`,
  String.raw`\bAt ${NAME}, I\b(?! (?:would|will|can|could|hope|want|am keen|am interested))`,
  String.raw`\b(?:[Pp]reviously|[Ff]ormerly) (?:at|with) ${NAME}`,
  String.raw`\b(?:I graduated|[Mm]y degree(?: in [\w ]{1,40}?)?|I (?:have|hold|earned) an? (?:[\w'’]+ ){0,3}?degree(?: in [\w ]{1,40}?)?) from (?:the )?${NAME}`,
];
const A_JOB_HELD =
  /\b(?:my (?:previous|current|last|present|former) (?:job|role|position|employer|company|team)|my (?:internship|employer)|I(?:['’]ve| have)? (?:worked|interned) (?:at|for) an?)\b/i;

const employerWarnings = (text: string, facts: Fact[]) => {
  // A skill that happens to carry a company's name is not a job there.
  const places = facts.filter((fact) => !fact.text.startsWith('Skill:')).map((fact) => fact.text).join('\n');
  const unknown = EMPLOYER_CLAIMS.flatMap((pattern) =>
    [...text.matchAll(new RegExp(pattern, 'g'))].map((found) => found[1].replace(/['’]s$/, '')),
  ).filter((name) => !new RegExp(`(?<![A-Za-z0-9])${escape(name)}(?![A-Za-z0-9])`, 'i').test(places));

  if (unknown.length > 0) {
    return [`It says you worked or studied somewhere that is in none of your approved facts: ${listed(unknown)}.`];
  }

  return A_JOB_HELD.test(text) && !facts.some((fact) => fact.text.startsWith('Experience:'))
    ? ['It speaks of a job you have held, but none of your approved facts is a job.']
    : [];
};

// Lengths of time, in digits or words.
const SMALL = [
  'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty',
];
const HOW_MANY = String.raw`\d+(?:\.\d+)?|${SMALL.join('|')}|thirty|several|many|a few|few|a couple of|couple of|half a|a dozen|an?(?=[ -](?:year|decade))`;
const DURATION = new RegExp(String.raw`\b(${HOW_MANY})(?:\+|[ -]plus| or more)?[ -](year|month|decade)s?\b`, 'gi');
const UNCOUNTED = /\b(?:years|decades) of (?:[\w-]+ ){0,3}?experience\b|\bfor (?:years|decades)\b/gi;

const amountOf = (words: string) => {
  const lower = words.toLowerCase();
  const at = SMALL.indexOf(lower);

  return at >= 0 ? String(at + 1) : lower === 'a' || lower === 'an' ? '1' : lower;
};

const durations = (text: string) => [
  ...[...text.matchAll(DURATION)].map(([phrase, amount, unit]) => ({
    phrase,
    key: `${amountOf(amount)} ${unit.toLowerCase()}`,
  })),
  ...[...text.replace(DURATION, ' ').matchAll(UNCOUNTED)].map(([phrase]) => ({ phrase, key: phrase.toLowerCase() })),
];

// Against approved facts only: "8 years preferred" in a job advert is not the sender's experience.
const durationWarnings = (text: string, approved: string) => {
  const known = new Set([
    ...durations(approved).map(({ key }) => key),
    ...[...approved.matchAll(/Years used: (\d+(?:\.\d+)?)/g)].map((found) => `${found[1]} year`),
  ]);
  const unknown = durations(text).filter(({ key }) => !known.has(key));

  return unknown.length > 0
    ? [`Check these lengths of time, which none of your approved facts states: ${listed(unknown.map(({ phrase }) => phrase))}.`]
    : [];
};

const AMOUNT_IN_WORDS = new RegExp(
  String.raw`\b(?:(?:${SMALL.slice(1).join('|')}|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|dozens of|hundreds of|thousands of|millions of)[ -](?:percent|per cent|users|customers|clients|requests|engineers|developers|people|projects|services|times)|doubled|tripled|quadrupled|halved|tenfold)\b`,
  'gi',
);

const amountWarnings = (text: string, approved: string) => {
  const known = approved.toLowerCase();
  const unknown = [...text.matchAll(AMOUNT_IN_WORDS)].map(([phrase]) => phrase).filter((phrase) => !known.includes(phrase.toLowerCase()));

  return unknown.length > 0
    ? [`Check these amounts written in words, which none of your approved facts states: ${listed(unknown)}.`]
    : [];
};

// Well-known technology names. A name that is also an everyday word is matched only as written.
const ANY_CASE = [
  'JavaScript', 'TypeScript', 'Python', 'Kotlin', 'PHP', 'C++', 'C#', 'Scala', 'Node.js|NodeJS', 'Next.js', 'Angular',
  'Svelte', 'Django', 'FastAPI', 'Laravel', 'NestJS', 'GraphQL', 'gRPC', 'PostgreSQL|Postgres', 'MySQL', 'MongoDB',
  'Redis', 'Cassandra', 'DynamoDB', 'Elasticsearch', 'Kafka', 'RabbitMQ', 'Docker', 'Kubernetes|K8s', 'Terraform',
  'Ansible', 'Jenkins', 'AWS|Amazon Web Services', 'GCP|Google Cloud', 'Azure', 'Linux', 'Hadoop', 'Airflow',
  'TensorFlow', 'PyTorch', 'LangChain', 'Prometheus', 'Grafana', 'Nginx', 'Firebase', 'Supabase', 'SQL', 'Redux',
  'Flutter', 'Android', 'iOS',
];
const AS_WRITTEN = [
  'Java', 'Go|Golang', 'Rust', 'Ruby', 'Swift', 'Elixir', 'React', 'Vue|Vue.js', 'Flask', 'Rails', 'Spring',
  'Express', 'Spark', 'Snowflake', 'Deno', '.NET',
];

const technology = (names: string, flags: string) => {
  const aliases = names.split('|');
  const alternatives = aliases
    .map((name) => escape(name) + (name === 'Go' ? String.raw`(?![ -](?:ahead|through|over|for|to|on|back)\b)` : ''))
    .join('|');

  return { aliases, pattern: new RegExp(String.raw`(?<![A-Za-z0-9.])(?:${alternatives})(?![A-Za-z0-9+#])`, flags) };
};

const TECHNOLOGIES = [...ANY_CASE.map((names) => technology(names, 'i')), ...AS_WRITTEN.map((names) => technology(names, ''))];

const technologyWarnings = (text: string, approved: string, sources: string, unapprovedSkills: string[]) => {
  // Skills on file but not approved have their own warning.
  const skipped = new Set(unapprovedSkills.map((skill) => skill.toLowerCase()));
  const unknown = TECHNOLOGIES.filter(
    ({ aliases, pattern }) =>
      pattern.test(text) && !pattern.test(approved) && !aliases.some((name) => skipped.has(name.toLowerCase())),
  );
  const names = (inSources: boolean) =>
    unknown.filter(({ pattern }) => pattern.test(sources) === inSources).map(({ aliases }) => aliases[0]);

  return [
    names(false).length > 0 && `It names technologies that are in no approved fact or source: ${listed(names(false))}.`,
    names(true).length > 0 &&
      `It names technologies that are only in the sources, not in your approved facts. Check it does not say you know them: ${listed(names(true))}.`,
  ].filter((warning): warning is string => Boolean(warning));
};

// Claims about the company's money, hiring and growth.
const FUNDING =
  /\b(?:series [a-h]\b|(?:pre-)?seed (?:round|funding)|funding\b|funded\b|fundrais\w*|venture capital|investors?\b|valuation\b|acquisition\b|acquired by\b|(?:you|they|has|have) acquired\b|IPO\b|unicorn\b|your (?:recent )?raise\b|raised [^.\n]{0,30}?(?:round\b|capital\b|million\b|billion\b|crore\b|[$€£₹]))/i;
const HIRING_CLAIM =
  /\b(?:you(?:['’]re| are| were)|team(?:['’]s| is| was)|(?<!\bI )(?:is|are)) (?:also |actively |currently |now )?(?:hiring|recruiting)\b|\b(?:your|the|this) (?:[\w/+-]+ ){0,4}?(?:posting|job ad|advert|opening|vacancy|job listing|open (?:role|position))\b/i;
const HIRING_SOURCE = /\b(?:hiring|recruit\w*|vacanc\w*|open (?:roles?|positions?)|we(?:['’]re| are) looking|join (?:us|our team))\b/i;
const GROWTH_CLAIM =
  /\b(?:you(?:['’]re| are)|(?:team|company|business) (?:is|has been)) (?:also |now )?(?:rapidly |quickly |fast[- ])?(?:growing|expanding|scaling up)\b|\byour (?:recent |rapid |impressive )?(?:growth|expansion)\b|\b(?:growing|expanding) (?:your|its|their) (?:[\w-]+ )?(?:team|company)\b/i;
const GROWTH_SOURCE = /\b(?:grow(?:s|ing|th|n)?|expan(?:d|ds|ding|sion)|scaling up)\b/i;

const companyWarnings = (text: string, evidence: Evidence[]) => {
  const warnings: string[] = [];
  const sources = evidence.map((item) => item.text).join('\n');
  // A question, or "if you are hiring", claims nothing.
  const statements = text
    .split(/(?<=[.!?])\s+|\n+/)
    .filter((sentence) => !sentence.trim().endsWith('?') && !/\b(?:if|whether)\b/i.test(sentence))
    .join('\n');

  if (FUNDING.test(text)) {
    warnings.push(
      FUNDING.test(sources)
        ? 'Check what it says about funding or an acquisition against the sources.'
        : 'It speaks of funding or an acquisition, and no source mentions funding. Remove it unless you know it is true.',
    );
  }

  const hasHiringEvidence =
    evidence.some((item) => item.kind === 'job' || item.kind === 'signals') || HIRING_SOURCE.test(sources);

  if (HIRING_CLAIM.test(statements) && !hasHiringEvidence) {
    warnings.push('It says they are hiring or have an opening, but no job or hiring signal is on record.');
  }
  if (GROWTH_CLAIM.test(statements) && !GROWTH_SOURCE.test(sources)) {
    warnings.push('It says they are growing, and no source mentions growth.');
  }

  return warnings;
};

export const claimWarnings = ({
  text,
  facts,
  evidence,
  unapprovedSkills,
}: {
  text: string;
  facts: Fact[];
  evidence: Evidence[];
  unapprovedSkills: string[];
}): string[] => {
  const approved = facts.map((fact) => fact.text).join('\n');

  return [
    ...employerWarnings(text, facts),
    ...durationWarnings(text, approved),
    ...amountWarnings(text, approved),
    ...technologyWarnings(text, approved, evidence.map((item) => item.text).join('\n'), unapprovedSkills),
    ...companyWarnings(text, evidence),
  ];
};
