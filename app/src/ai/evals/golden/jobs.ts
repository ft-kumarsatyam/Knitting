// Job postings and where they can be worked from. Invented to look like real ones, with the label
// I think is right. The owner has not checked these.
import { type GoldenSet } from 'src/ai/evals/run';
import { SCOPE_CLASSES, SCOPE_TASK } from 'src/ai/evals/tasks';

type Label = (typeof SCOPE_CLASSES)[number];

// title, location, description, label, note
const rows: [Label, string, string, string, string?][] = [
  ['WORLDWIDE', 'Backend Engineer', 'Remote, anywhere in the world', 'We hire globally and work asynchronously across time zones. Node and Postgres.'],
  ['WORLDWIDE', 'Full Stack Engineer', 'Remote', 'We are a fully distributed team and welcome applicants from any country. React, TypeScript.'],
  ['WORLDWIDE', 'ML Engineer', 'Work from anywhere', 'Join our remote-first team. No office, no location restriction. Python, PyTorch.'],
  ['WORLDWIDE', 'Founding Engineer', 'Global (Remote)', 'We have people in 14 countries and pay local-market-independent salaries.'],
  ['WORLDWIDE', 'Frontend Engineer', 'Remote - Worldwide', 'Any timezone works if you overlap a few hours with Berlin.'],
  ['WORLDWIDE', 'AI Engineer', 'Remote', 'Open to candidates everywhere. We handle contracting through an employer of record in your country.'],
  ['WORLDWIDE', 'Platform Engineer', 'Anywhere', 'Fully remote and international. Kubernetes, Go.'],
  ['WORLDWIDE', 'Software Engineer', 'Remote (worldwide)', 'We cannot sponsor visas because you do not need to move: work from wherever you live.'],

  ['NAMED_COUNTRIES', 'Backend Engineer', 'Remote (Canada or US)', 'Open to candidates in Canada and the United States. Go.'],
  ['NAMED_COUNTRIES', 'Full Stack Engineer', 'Remote - EU only', 'You must live in an EU member state. Our contracts are with EU entities.'],
  ['NAMED_COUNTRIES', 'ML Engineer', 'Remote, India', 'We hire in India only for this role. Bengaluru time overlap needed.'],
  ['NAMED_COUNTRIES', 'AI Engineer', 'Europe (CET +/- 2 hours)', 'Remote within European time zones.'],
  ['NAMED_COUNTRIES', 'Frontend Engineer', 'Remote - LATAM', 'Based anywhere in Latin America with a Pacific or Eastern overlap.'],
  ['NAMED_COUNTRIES', 'Software Engineer', 'Remote, United Kingdom', 'UK residents with the right to work in the UK.'],
  ['NAMED_COUNTRIES', 'Data Engineer', 'Remote (Germany, Netherlands, Poland)', 'We have entities in these three countries only.'],
  ['NAMED_COUNTRIES', 'Backend Engineer', 'Remote (APAC)', 'Singapore, Australia, India and Japan time zones. Rust.', 'Regions count as named places.'],

  ['US_ONLY', 'Backend Engineer', 'Remote (US)', 'Open to candidates in the United States.'],
  ['US_ONLY', 'Full Stack Engineer', 'Remote', 'You must be located in the United States and authorised to work here. We cannot sponsor.'],
  ['US_ONLY', 'ML Engineer', 'United States (Remote)', 'US-based remote only, any state except NY and CA.'],
  ['US_ONLY', 'AI Engineer', 'Remote, USA', 'US residents only due to our payroll setup.'],
  ['US_ONLY', 'Frontend Engineer', 'Remote - US only', 'Occasional travel to Denver for team weeks.'],
  ['US_ONLY', 'Platform Engineer', 'Remote', 'We are a Delaware company without foreign entities, so we can only hire remote employees who live in the U.S.'],
  ['US_ONLY', 'Software Engineer', 'Remote (North America)', 'Must be authorized to work in the United States without sponsorship.', 'Hard: the place says North America but the requirement is US-only.'],
  ['US_ONLY', 'Founding Engineer', 'Remote within the US', 'East coast hours preferred.'],

  ['NOT_REMOTE', 'Backend Engineer', 'Austin, TX', 'On-site five days a week at our Austin office. Go and Postgres.'],
  ['NOT_REMOTE', 'Full Stack Engineer', 'Bangalore', 'Hybrid: three days a week in our Indiranagar office.'],
  ['NOT_REMOTE', 'ML Engineer', 'London', 'In-office role. We believe in working together in person.'],
  ['NOT_REMOTE', 'AI Engineer', 'Berlin', 'Relocation to Berlin is required. This role is not remote.'],
  ['NOT_REMOTE', 'Frontend Engineer', 'San Francisco, CA', 'Hybrid, in our SoMa office Tuesday to Thursday.'],
  ['NOT_REMOTE', 'Software Engineer', 'New York', 'This is an on-site position. Remote candidates will not be considered.'],
  ['NOT_REMOTE', 'Data Engineer', 'Pune', 'Work from office. Relocation assistance available.'],
  ['NOT_REMOTE', 'Platform Engineer', 'Remote-friendly', 'Our Toronto office is the base for this role and we expect you in the office two days a week.', 'Hard: the title says remote-friendly but the role is hybrid.'],

  ['NOT_STATED', 'Backend Engineer', 'Remote', 'Join our fast-growing team and build APIs in Node.'],
  ['NOT_STATED', 'Full Stack Engineer', 'San Francisco, CA', 'We are looking for a full stack engineer to ship product features.'],
  ['NOT_STATED', 'ML Engineer', '', 'Work on ranking models used by millions of people.'],
  ['NOT_STATED', 'AI Engineer', 'Remote', 'Build LLM features. Competitive salary and equity.'],
  ['NOT_STATED', 'Frontend Engineer', 'Bengaluru', 'React and TypeScript. We care about accessibility.'],
  ['NOT_STATED', 'Software Engineer', 'Flexible', 'We offer flexible working. Talk to us about what suits you.'],
  ['NOT_STATED', 'Founding Engineer', 'Europe', 'Early-stage startup in the AI space.'],
  ['NOT_STATED', 'Platform Engineer', 'Remote', 'We support remote work and have a great team culture.', 'Hard: mentions remote support but never says where.'],
];

export const JOB_SCOPE_SET: GoldenSet<Label> = {
  id: 'job-scope',
  task: SCOPE_TASK,
  labels: 'draft',
  origin: 'synthetic',
  cases: rows.map(([label, title, location, description, note], index) => ({
    id: `job-${String(index + 1).padStart(2, '0')}`,
    input: { title, location, description },
    label,
    ...(note ? { note } : {}),
  })),
};
