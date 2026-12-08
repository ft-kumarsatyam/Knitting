// Company priority score (blueprint 9.2 and 9.3). Pure: "now" is passed in. Unknown gives no points.
import { approvedSkills, buildTerms, requirements, ROLE_NAMES, rolesIn } from 'src/ai/scoring/terms';
import { type Candidate, component, type JobRecord, type Score, total } from 'src/ai/scoring/types';

export const COMPANY_PRIORITY_RULES = {
  version: 'company-priority-v1',
  openRole: 35,
  remote: 20,
  funding: 20,
  stack: 15,
  contact: 10,
  fundingMonths: 12,
} as const;

export type ContactRecord = {
  personName?: string | null;
  jobTitle?: string | null;
  contactStatus?: string | null;
  // The contact method.
  address?: string | null;
  methodType?: string | null;
  source?: string | null;
  verificationState?: string | null;
};

export type CompanyEvidence = {
  jobs: JobRecord[];
  contacts: ContactRecord[];
  // The CRM has no funding field today. Counted only with a date and a source.
  funding?: { announcedAt: string; sourceUrl: string };
};

// A whole part of the location has to say it: "Anywhere in the US" is not "anywhere".
const eligible = (location: string, markets: string[]) => {
  const open = ['worldwide', 'anywhere', 'global', 'anywhere in the world'];

  if (markets.includes('INDIA')) open.push('india', 'apac', 'asia', 'asia pacific');

  return location
    .toLowerCase()
    .split(/[,;/|()·]|\s[-–—]\s|\bor\b/)
    .map((part) => part.replace(/\bremote\b/g, '').replace(/^\W+|\W+$/g, '').replace(/^in /, ''))
    .some((part) => open.includes(part));
};

const RELEVANT_TITLE = /recruit|talent|hiring|engineering|\bcto\b|founder/i;
const HIRING_INBOX = /^(?:careers?|jobs?|hiring|recruiting|recruitment|talent)@/i;

const contactSignal = (contacts: ContactRecord[]) => {
  const usable = contacts.filter(
    (contact) =>
      contact.methodType === 'EMAIL' && contact.contactStatus !== 'DO_NOT_CONTACT' && contact.source !== 'PATTERN_GUESS',
  );

  if (
    usable.some(
      (contact) => contact.personName?.trim() && contact.verificationState === 'VALID' && RELEVANT_TITLE.test(contact.jobTitle ?? ''),
    )
  ) {
    return 'A named recruiting or engineering contact has a Valid address.';
  }

  const inbox = usable.some(
    (contact) =>
      contact.source === 'PUBLIC_PAGE' &&
      HIRING_INBOX.test(contact.address ?? '') &&
      ['VALID', 'ROLE_BASED'].includes(contact.verificationState ?? ''),
  );

  return inbox ? 'A published hiring inbox is on file.' : undefined;
};

export const scoreCompanyPriority = (candidate: Candidate, company: CompanyEvidence, now: Date): Score => {
  const rules = COMPANY_PRIORITY_RULES;
  const profiles = candidate.profiles.filter((profile) => profile.approvedForOutreach === true);
  const targets = profiles.flatMap((profile) => profile.targetRoles ?? []);
  const markets = profiles.flatMap((profile) => profile.targetMarkets ?? []);
  // Only a listing known to be active counts as open.
  const active = company.jobs.filter((job) => job.listingState === 'ACTIVE');

  const matching = [...new Set(active.flatMap((job) => rolesIn(job.name ?? '')).filter((role) => targets.includes(role)))].sort();
  const roleKnown = active.length > 0 && targets.length > 0;

  const remote = active.filter((job) => job.remotePolicy === 'REMOTE');
  const open = remote.some((job) => eligible(job.location ?? '', markets));
  // "No" is only known when every open job says it is not remote.
  const notRemote = active.length > 0 && active.every((job) => ['HYBRID', 'ONSITE'].includes(job.remotePolicy ?? ''));

  const funding = company.funding;
  const announced = funding && /^https?:\/\/\S+$/i.test(funding.sourceUrl) ? new Date(funding.announcedAt) : undefined;
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - rules.fundingMonths);
  const fundingKnown = Boolean(announced && !Number.isNaN(announced.getTime()) && announced <= now);
  const recent = fundingKnown && announced! >= cutoff;

  const posted = company.jobs.filter((job) => job.listingState !== 'CLOSED');
  const terms = buildTerms(candidate.skills, posted);
  const stack = [
    ...new Set(
      posted.flatMap((job) => {
        const wanted = requirements(job, terms);

        return [...wanted.required, ...wanted.preferred];
      }),
    ),
  ].sort();
  const held = approvedSkills(candidate);
  const overlap = stack.filter((name) => held.has(name.toLowerCase()));
  const stackKnown = stack.length > 0 && held.size > 0;

  const contact = contactSignal(company.contacts);

  return total(rules.version, [
    component(
      'openRole',
      'Open role matching your targets',
      rules.openRole,
      matching.length ? rules.openRole : 0,
      roleKnown ? rules.openRole : 0,
      !roleKnown
        ? 'Unknown: needs a listing marked Active and approved target roles.'
        : matching.length
          ? `Active listing for: ${matching.map((role) => ROLE_NAMES[role] ?? role).join(', ')}.`
          : 'No active listing matches your target roles.',
    ),
    component(
      'remote',
      'Remote and open to your location',
      rules.remote,
      open ? rules.remote : 0,
      open || notRemote ? rules.remote : 0,
      open
        ? 'An active remote job names a location that includes you.'
        : notRemote
          ? 'Every active job is hybrid or onsite.'
          : remote.length
            ? 'Unknown: a job is remote but does not clearly say it is open to your location.'
            : 'Unknown: no active job states it is remote.',
    ),
    component(
      'funding',
      'Funding in the last 12 months',
      rules.funding,
      recent ? rules.funding : 0,
      fundingKnown ? rules.funding : 0,
      !fundingKnown
        ? 'Unknown: no dated, sourced funding is on file.'
        : `Funding dated ${announced!.toISOString().slice(0, 10)} (${funding!.sourceUrl})${recent ? '.' : ', older than 12 months.'}`,
    ),
    component(
      'stack',
      'Stack overlap with approved skills',
      rules.stack,
      stackKnown ? (rules.stack * overlap.length) / stack.length : 0,
      stackKnown ? rules.stack : 0,
      !stack.length
        ? 'Unknown: no technology was recognised in the job posts.'
        : !held.size
          ? 'Unknown: no approved skill at working knowledge or above.'
          : `You have ${overlap.length} of ${stack.length}: ${overlap.join(', ') || 'none'}. Missing: ${stack.filter((name) => !held.has(name.toLowerCase())).join(', ') || 'none'}.`,
    ),
    component(
      'contact',
      'Someone to write to',
      rules.contact,
      contact ? rules.contact : 0,
      contact ? rules.contact : 0,
      contact ?? 'Unknown: no named relevant contact or published hiring inbox is on file.',
    ),
  ]);
};
