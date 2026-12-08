// Rebuilds a candidate from untrusted input: what a source, a file or the caller sent.
import { isEmailSyntax, normalizeEmail } from 'src/contacts/address';
import { cleanBlock, cleanLine, toIsoDate } from 'src/discovery/text';
import {
  BOARD_KINDS,
  type Candidate,
  EMAIL_SOURCES,
  EMPLOYMENT_TYPES,
  FEED_KINDS,
  type Origin,
  REMOTE_POLICIES,
} from 'src/discovery/types';
import { webLink } from 'src/discovery/urls';

const ORIGINS: string[] = [...BOARD_KINDS, ...FEED_KINDS, 'CAREERS_PAGE', 'HACKER_NEWS', 'REMOTE_OK', 'REMOTIVE', 'HIMALAYAS', 'JOBICY', 'ARBEITNOW', 'WORKING_NOMADS', 'WE_WORK_REMOTELY', 'YC_DIRECTORY', 'HUNTER', 'MANUAL', 'CSV'];

export const EVIDENCE_LENGTH = 300;

const optional = (value: unknown, length = 200) => cleanLine(value, length) || undefined;

const oneOf = <TValue extends string>(values: readonly TValue[], value: unknown, fallback: TValue): TValue =>
  values.includes(value as TValue) ? (value as TValue) : fallback;

const withoutEmpty = <TObject extends object>(object: TObject): TObject =>
  Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined)) as TObject;

// Problems are reasons the row cannot be saved as it is.
export const sanitizeCandidate = (input: Candidate): { candidate: Candidate; problems: string[]; notes: string[] } => {
  const problems: string[] = [];
  const notes: string[] = [];
  const raw: any = input ?? {};
  const candidate: Candidate = {
    key: cleanLine(raw.key, 500),
    origin: oneOf(ORIGINS as Origin[], raw.origin, 'MANUAL'),
    provenance: {
      sourceUrl: webLink(raw.provenance?.sourceUrl) ?? null,
      retrievedAt: toIsoDate(raw.provenance?.retrievedAt) ?? '',
      evidence: cleanLine(raw.provenance?.evidence, EVIDENCE_LENGTH),
    },
  };

  if (!candidate.provenance.retrievedAt || !candidate.provenance.evidence) {
    problems.push('No retrieval time or evidence for this row.');
  }

  if (raw.company) {
    const name = cleanLine(raw.company.name);

    if (name || raw.company.id) {
      candidate.company = withoutEmpty({
        id: optional(raw.company.id, 60),
        name,
        website: webLink(raw.company.website),
        linkedinUrl: webLink(raw.company.linkedinUrl),
        careersUrl: webLink(raw.company.careersUrl),
      });
    }
  }

  if (raw.person) {
    const firstName = cleanLine(raw.person.firstName, 100);
    const lastName = cleanLine(raw.person.lastName, 100);

    if (firstName || lastName) {
      candidate.person = withoutEmpty({
        firstName,
        lastName,
        title: optional(raw.person.title),
        profileUrl: webLink(raw.person.profileUrl),
        relevance: optional(raw.person.relevance, 500),
      });
    }
  }

  if (raw.email?.address) {
    const address = normalizeEmail(cleanLine(raw.email.address, 260));

    if (!isEmailSyntax(address)) {
      notes.push(`"${cleanLine(address, 60)}" is not an email address and is left out.`);
    } else if (!candidate.person) {
      problems.push('An email address needs the name of the person it belongs to.');
    } else {
      // A row that does not say where the address came from is treated as a guess.
      candidate.email = { address, source: oneOf(EMAIL_SOURCES, raw.email.source, 'PATTERN_GUESS') };
    }
  }

  if (raw.job) {
    const title = cleanLine(raw.job.title);

    if (title) {
      candidate.job = withoutEmpty({
        title,
        url: webLink(raw.job.url),
        location: optional(raw.job.location),
        remotePolicy: oneOf(REMOTE_POLICIES, raw.job.remotePolicy, 'UNKNOWN'),
        employmentType: oneOf(EMPLOYMENT_TYPES, raw.job.employmentType, 'UNKNOWN'),
        salaryRange: optional(raw.job.salaryRange),
        description: cleanBlock(raw.job.description) || undefined,
        atsProvider: optional(raw.job.atsProvider, 60),
        externalKey: optional(raw.job.externalKey, 500),
        postedAt: toIsoDate(raw.job.postedAt),
        expiresAt: toIsoDate(raw.job.expiresAt),
      });
    }
  }

  if (raw.funding) {
    candidate.funding = withoutEmpty({
      headline: cleanLine(raw.funding.headline),
      amount: optional(raw.funding.amount, 60),
      round: optional(raw.funding.round, 40),
      announcedOn: toIsoDate(raw.funding.announcedOn),
    });
  }

  if (!candidate.company && !candidate.person && !candidate.job) {
    problems.push(
      candidate.funding
        ? 'The company name is not clear from the headline. Add the company by hand.'
        : 'Nothing to save: a company, person or job needs a name.',
    );
  }

  return { candidate, problems, notes };
};

export const signalLine = ({ funding, provenance }: Candidate): string | undefined => {
  if (!funding) return undefined;

  const details = [funding.amount, funding.round].filter(Boolean).join(', ');
  const date = (funding.announcedOn ?? provenance.retrievedAt).slice(0, 10);
  const dateNote = funding.announcedOn ? '' : ' (date seen)';

  return `${date}${dateNote}: Funding${details ? ` (${details})` : ''}: ${funding.headline} ${provenance.sourceUrl ?? ''}`.trim();
};
