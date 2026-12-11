// One sentence from a draft, and the evidence it may rely on. Invented. The label is whether the
// evidence backs the sentence at the level it states.
import { type GoldenSet } from 'src/ai/evals/run';
import { SUPPORT_CLASSES, SUPPORT_TASK } from 'src/ai/evals/tasks';

type Label = (typeof SUPPORT_CLASSES)[number];

const rows: [Label, string, string, string?][] = [
  ['SUPPORTED', 'Your team shipped a realtime sync engine in 2025.', 'Orbit blog, March 2025: Orbit launches its realtime sync engine, built on CRDTs.'],
  ['SUPPORTED', 'I have used Go to build internal services.', 'Candidate fact: Go. Built internal billing and notification services in Go at a previous employer.'],
  ['SUPPORTED', 'I noticed you are hiring a senior backend engineer.', 'Orbit careers page: Senior Backend Engineer, remote. Posted 3 December 2026.'],
  ['SUPPORTED', 'Orbit raised a seed round last year.', 'TechCrunch, May 2025: Orbit raises a $4M seed round led by Northfield.', 'Last year relative to a 2026 draft.'],
  ['SUPPORTED', 'I am currently learning Rust.', 'Candidate fact: Rust, learning (6 months). Two small side projects.'],
  ['SUPPORTED', 'Your engineering team is based in Berlin.', 'Orbit about page: Our engineering team works from our Berlin office.'],
  ['SUPPORTED', 'I built a React dashboard used by about 200 internal users.', 'Candidate fact: React. Built an internal analytics dashboard used by roughly 200 staff.'],
  ['SUPPORTED', 'Thank you for your time.', 'Candidate fact: name is Asha Rao.', 'A courtesy line makes no claim.'],

  ['UNSUPPORTED', 'I saw you raised a Series B.', 'TechCrunch, May 2025: Orbit raises a $4M seed round led by Northfield.', 'Contradicts the seed round.'],
  ['UNSUPPORTED', 'I have five years of Go experience.', 'Candidate fact: Go, learning (6 months).', 'The level is overstated.'],
  ['UNSUPPORTED', 'We both worked at Stripe, so I wanted to reach out.', 'Candidate fact: worked at a payments startup. Recipient: Dev Rao, CTO at Orbit.', 'An invented shared employer.'],
  ['UNSUPPORTED', 'Your recent launch of the mobile app impressed me.', 'Orbit blog, March 2025: Orbit launches its realtime sync engine.', 'The evidence has no mobile app.'],
  ['UNSUPPORTED', 'I increased query speed by 40 percent.', 'Candidate fact: Postgres. Tuned slow queries on the reporting database.', 'A number the facts do not give.'],
  ['UNSUPPORTED', 'Orbit has doubled its headcount this year.', 'Orbit about page: We are a team of 22 people.', 'No growth figure in the evidence.'],
  ['UNSUPPORTED', 'Marco suggested I write to you.', 'Recipient: Priya Nair, head of engineering at Orbit.', 'An invented referral.'],
  ['UNSUPPORTED', 'I led a team of eight engineers.', 'Candidate fact: Led a small project team at a previous employer (size not stated).', 'A specific number the fact does not state.'],

  ['UNCLEAR', 'You are hiring backend engineers.', 'Orbit careers page lists three open roles.', 'The roles are not named.'],
  ['UNCLEAR', 'I have worked with CRDTs.', 'Candidate fact: Built a collaborative text editor using operational transforms.', 'Related but not the same.'],
  ['UNCLEAR', 'Orbit is growing quickly.', 'Orbit about page: We are a team of 22 people. Founded in 2024.', 'Size and age, no growth stated.'],
  ['UNCLEAR', 'I have experience with Kubernetes in production.', 'Candidate fact: Kubernetes. Deployed services to a staging cluster.', 'Staging is not production.'],
  ['UNCLEAR', 'Your team uses TypeScript.', 'Orbit job post: Frontend Engineer. React and modern web tooling.', 'React suggests but does not state TypeScript.'],
  ['UNCLEAR', 'You recently expanded to Europe.', 'Orbit about page: Offices in Berlin and Austin.', 'Offices are listed, no dates.'],
  ['UNCLEAR', 'I led the migration of our monolith.', 'Candidate fact: Took part in migrating a monolith to services.', 'Took part versus led.'],
  ['UNCLEAR', 'Your product is used by large enterprises.', 'Orbit blog: Our customers include teams at several well-known companies.', 'No names or sizes.'],
];

export const FACT_SUPPORT_SET: GoldenSet<Label> = {
  id: 'fact-support',
  task: SUPPORT_TASK,
  labels: 'draft',
  origin: 'synthetic',
  cases: rows.map(([label, sentence, evidence, note], index) => ({
    id: `fact-${String(index + 1).padStart(2, '0')}`,
    input: { sentence, evidence },
    label,
    ...(note ? { note } : {}),
  })),
};
