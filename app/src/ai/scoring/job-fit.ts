// Job fit score (blueprint 9.1 and 9.3). Pure: the same candidate, job and rules give the same result.
// It is Knitting's own estimate, not an employer's ATS score.
import { approvedSkills, buildTerms, levelsIn, requirements, ROLE_NAMES, rolesIn, termsIn } from 'src/ai/scoring/terms';
import { type Candidate, component, type JobRecord, type Score, total } from 'src/ai/scoring/types';

export const JOB_FIT_RULES = {
  version: 'job-fit-v1',
  requiredSkills: 45,
  preferredSkills: 15,
  experienceEvidence: 20,
  role: 5,
  seniority: 5,
  resumeSections: 7,
  resumeOnePage: 3,
} as const;

export type JobFit = Score & {
  missingRequired: string[];
  missingPreferred: string[];
  // Held, but no approved experience or project mentions it.
  notShownInWork: string[];
};

const list = (names: string[]) => names.join(', ') || 'none';

export const scoreJobFit = (candidate: Candidate, job: JobRecord): JobFit => {
  const rules = JOB_FIT_RULES;
  const terms = buildTerms(candidate.skills, [job]);
  const { required, preferred } = requirements(job, terms);
  const held = approvedSkills(candidate);
  const has = (name: string) => held.has(name.toLowerCase());
  const noSkills = 'You have no skill marked Approved for outreach at working knowledge or above.';

  const skillShare = (key: string, label: string, max: number, wanted: string[], none: string) => {
    const matched = wanted.filter(has);
    const judged = wanted.length > 0 && held.size > 0;

    return component(
      key,
      label,
      max,
      judged ? (max * matched.length) / wanted.length : 0,
      judged ? max : 0,
      !wanted.length
        ? none
        : !held.size
          ? `${noSkills} The job asks for: ${list(wanted)}.`
          : `You have ${matched.length} of ${wanted.length}: ${list(matched)}.`,
    );
  };

  const work = candidate.work.filter((record) => record.approvedForOutreach === true);
  const workText = work.map((record) => [record.name, record.description, record.outcomes].filter(Boolean).join('. ')).join('\n');
  const inWork = new Set(termsIn(workText, terms));
  const shown = required.filter((name) => has(name) && inWork.has(name));
  const canJudgeWork = required.length > 0 && work.length > 0;

  const title = job.name ?? '';
  const profiles = candidate.profiles.filter((profile) => profile.approvedForOutreach === true);
  const targets = [...new Set(profiles.flatMap((profile) => profile.targetRoles ?? []))].sort();
  const roles = rolesIn(title);
  const roleKnown = title.trim() !== '' && targets.length > 0;
  const roleMatch = roles.filter((role) => targets.includes(role));
  const jobLevels = levelsIn(job.seniority?.trim() ? job.seniority : title);
  const wantedLevels = levelsIn(profiles.map((profile) => profile.targetSeniority ?? '').join(' '));
  const levelKnown = jobLevels.length > 0 && wantedLevels.length > 0;
  const levelMatch = jobLevels.some((level) => wantedLevels.includes(level));

  const alignment = component(
    'roleAlignment',
    'Role and seniority',
    rules.role + rules.seniority,
    (roleKnown && roleMatch.length ? rules.role : 0) + (levelKnown && levelMatch ? rules.seniority : 0),
    (roleKnown ? rules.role : 0) + (levelKnown ? rules.seniority : 0),
    [
      !roleKnown
        ? 'Role: unknown (needs a job title and approved target roles).'
        : roleMatch.length
          ? `Role: matches ${roleMatch.map((role) => ROLE_NAMES[role] ?? role).join(', ')}.`
          : 'Role: the title does not match your target roles.',
      !levelKnown
        ? 'Seniority: unknown (needs a level on both the job and your approved profile).'
        : `Seniority: the job is ${jobLevels.join(' or ')}; you want ${wantedLevels.join(' or ')}.`,
    ].join(' '),
  );

  const resume = candidate.resume?.approvedForOutreach === true ? candidate.resume : undefined;
  const sections = resume
    ? ['experience', 'skills', 'education'].filter((name) => new RegExp(`^\\W*(?:work |technical )?${name}\\W*$`, 'im').test(resume.text))
    : [];
  const readability = component(
    'resumeReadability',
    'Resume readability',
    rules.resumeSections + rules.resumeOnePage,
    resume ? (rules.resumeSections * sections.length) / 3 + (resume.pages === 1 ? rules.resumeOnePage : 0) : 0,
    resume ? rules.resumeSections + rules.resumeOnePage : 0,
    resume
      ? `Found ${sections.length} of 3 standard headings; ${resume.pages} page(s).`
      : 'Not checked: no approved resume text was supplied.',
  );

  return {
    ...total(rules.version, [
      skillShare('requiredSkills', 'Required skills', rules.requiredSkills, required, 'No required skill was recognised in this job.'),
      skillShare('preferredSkills', 'Preferred skills', rules.preferredSkills, preferred, 'This job states no preferred skill that was recognised.'),
      component(
        'experienceEvidence',
        'Shown in your work',
        rules.experienceEvidence,
        canJudgeWork ? (rules.experienceEvidence * shown.length) / required.length : 0,
        canJudgeWork ? rules.experienceEvidence : 0,
        !required.length
          ? 'No required skill was recognised, so there is nothing to look for.'
          : !work.length
            ? 'No experience or project is marked Approved for outreach.'
            : `Approved experience or projects show ${shown.length} of ${required.length}: ${list(shown)}.`,
      ),
      alignment,
      readability,
    ]),
    missingRequired: required.filter((name) => !has(name)),
    missingPreferred: preferred.filter((name) => !has(name)),
    notShownInWork: required.filter((name) => has(name) && !inWork.has(name)),
  };
};
