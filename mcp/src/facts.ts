// The candidate facts an email may state: only entries the owner marked "Approved for outreach".
// The same wording and ids as app/src/ai/facts.ts, so a fact id means the same thing on both sides.
import { type Crm, readAll } from './crm.ts';
import { cleanLine } from './text.ts';

export type Fact = { id: string; text: string };

export type CandidateFacts = {
  facts: Fact[];
  // Every skill name on file, approved or not, so a draft that names an unapproved one is flagged.
  skillNames: { factId: string; name: string }[];
};

const LEVELS: Record<string, string> = {
  FAMILIAR: 'familiar',
  WORKING_KNOWLEDGE: 'working knowledge',
  PROFICIENT: 'proficient',
  ADVANCED: 'advanced',
};

const CHOICES: Record<string, string> = {
  BACKEND: 'Backend Engineer',
  SOFTWARE: 'Software Engineer',
  FULL_STACK: 'Full Stack Engineer',
  AI: 'GenAI / AI Engineer',
  INDIA: 'India',
  INTERNATIONAL_REMOTE: 'international remote',
  REMOTE: 'remote',
  HYBRID: 'hybrid',
  ONSITE: 'onsite',
};

const choices = (values: unknown) =>
  Array.isArray(values) ? values.map((value) => CHOICES[value] ?? '').filter(Boolean).join(', ') : '';

const sentence = (parts: (string | false | undefined | null)[]) =>
  cleanLine(parts.filter(Boolean).join('. ').replace(/\.\./g, '.'), 800);

const labelled = (label: string, value: unknown) => {
  const text = cleanLine(value, 600);

  return text && `${label}: ${text}`;
};

const APPROVED = { approvedForOutreach: { eq: true } };

export const loadCandidateFacts = async (crm: Crm): Promise<CandidateFacts> => {
  const read = (list: string, type: string, fields: string, filter: object = APPROVED) =>
    readAll(crm, list, `${type}FilterInput`, filter, fields, 5);
  const profiles = await read(
    'candidateProfiles',
    'CandidateProfile',
    'name headline summary targetRoles targetMarkets workArrangements targetSeniority portfolioLinks { primaryLinkUrl } approvedForOutreach',
  );
  // All skills, for their names only; the approved ones become facts below.
  const skills = await read(
    'candidateSkills',
    'CandidateSkill',
    'name level isLearning yearsUsed evidenceNote evidenceLink { primaryLinkUrl } showOnProfile approvedForOutreach',
    {},
  );
  const projects = await read(
    'candidateProjects',
    'CandidateProject',
    'name description outcomes projectLink { primaryLinkUrl } approvedForOutreach',
  );
  const experiences = await read(
    'candidateExperiences',
    'CandidateExperience',
    'name organisation startDate endDate description approvedForOutreach',
  );
  const educations = await read(
    'candidateEducations',
    'CandidateEducation',
    'name institution startDate endDate description approvedForOutreach',
  );

  // Strictly true, checked again here: anything else, including a missing value, is not approved.
  const approved = (records: any[]) => records.filter((record) => record.approvedForOutreach === true);
  const facts: Fact[] = [];
  const add = (id: string, text: string | false | undefined) => {
    if (text) facts.push({ id, text });
  };

  for (const profile of approved(profiles)) {
    const id = `profile:${profile.id}`;

    // The seeded placeholder is not the owner's name.
    add(`${id}:name`, profile.name !== 'My candidate profile' && labelled('Your name', profile.name));
    add(`${id}:headline`, labelled('Headline', profile.headline));
    add(`${id}:summary`, labelled('Summary', profile.summary));
    add(`${id}:roles`, labelled('Roles you are looking for', choices(profile.targetRoles)));
    add(`${id}:markets`, labelled('Places you are looking in', choices(profile.targetMarkets)));
    add(`${id}:arrangements`, labelled('Work arrangement you want', choices(profile.workArrangements)));
    add(`${id}:seniority`, labelled('Level you are looking for', profile.targetSeniority));
    add(`${id}:portfolio`, labelled('Portfolio', profile.portfolioLinks?.primaryLinkUrl));
  }

  for (const skill of approved(skills).filter((record) => record.showOnProfile !== false)) {
    const learning = skill.isLearning || skill.level === 'LEARNING';
    const level = learning ? 'currently learning' : LEVELS[skill.level];
    const name = cleanLine(skill.name, 100);

    add(
      `skill:${skill.id}`,
      name &&
        sentence([
          `Skill: ${name}${level ? ` (${level})` : ''}`,
          !learning && skill.yearsUsed > 0 && `Years used: ${skill.yearsUsed}`,
          labelled('Note', skill.evidenceNote),
          labelled('Link', skill.evidenceLink?.primaryLinkUrl),
        ]),
    );
  }

  for (const project of approved(projects)) {
    add(
      `project:${project.id}`,
      project.name &&
        sentence([
          `Project: ${cleanLine(project.name, 150)}`,
          cleanLine(project.description, 500),
          labelled('Outcomes', project.outcomes),
          labelled('Link', project.projectLink?.primaryLinkUrl),
        ]),
    );
  }

  const period = (record: any) =>
    record.startDate ? `${record.startDate} to ${record.endDate || 'no end date recorded'}` : '';

  for (const experience of approved(experiences)) {
    add(
      `experience:${experience.id}`,
      experience.name &&
        sentence([
          `Experience: ${cleanLine(experience.name, 150)}${experience.organisation ? ` at ${cleanLine(experience.organisation, 150)}` : ''}`,
          period(experience),
          cleanLine(experience.description, 500),
        ]),
    );
  }

  for (const education of approved(educations)) {
    add(
      `education:${education.id}`,
      education.name &&
        sentence([
          `Education: ${cleanLine(education.name, 150)}${education.institution ? `, ${cleanLine(education.institution, 150)}` : ''}`,
          period(education),
          cleanLine(education.description, 300),
        ]),
    );
  }

  return {
    facts,
    skillNames: skills
      .map((skill) => ({ factId: `skill:${skill.id}`, name: cleanLine(skill.name, 100) }))
      .filter((skill) => skill.name),
  };
};
