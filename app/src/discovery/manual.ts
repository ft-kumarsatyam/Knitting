// Manual add: the owner pastes a link and types the key details. Nothing is fetched.
import { cleanLine } from 'src/discovery/text';
import { type Candidate, type EmailSource, type ManualInput } from 'src/discovery/types';
import { boardFromLink, linkedInKind, webLink } from 'src/discovery/urls';

const EMAIL_SOURCE: Record<string, EmailSource> = {
  published: 'PUBLIC_PAGE',
  guess: 'PATTERN_GUESS',
  other: 'OTHER',
};

export const manualCandidate = (input: ManualInput, now: Date): Candidate => {
  const link = webLink(input.link);

  if (!link) {
    throw new Error('Paste the web link where you found this. It is saved as the source.');
  }

  const linkedIn = linkedInKind(link);
  const note = cleanLine(input.note);
  const candidate: Candidate = {
    key: `manual:${link}`,
    origin: 'MANUAL',
    provenance: {
      sourceUrl: link,
      retrievedAt: now.toISOString(),
      evidence: note ? `Added by hand: ${note}` : `Added by hand from ${link}`,
    },
  };

  if (input.company) {
    candidate.company = {
      ...input.company,
      linkedinUrl: linkedIn === 'company' ? link : undefined,
      careersUrl: input.company.careersUrl ?? (boardFromLink(link) ? link : undefined),
    };
    // A LinkedIn page pasted as the website is a profile link, not the company's domain.
    if (linkedInKind(input.company.website)) {
      candidate.company.linkedinUrl = input.company.website;
      candidate.company.website = undefined;
    }
  }

  if (input.person) {
    const { firstName, lastName = '', title, relevance, email, emailOrigin = '' } = input.person;

    candidate.person = {
      firstName,
      lastName,
      title,
      relevance,
      profileUrl: linkedIn === 'profile' ? link : undefined,
    };

    if (email?.trim()) {
      // An origin the owner did not state is treated as a guess.
      candidate.email = { address: email, source: EMAIL_SOURCE[emailOrigin] ?? 'PATTERN_GUESS' };
    }
  }

  if (input.job) {
    const { remotePolicy = 'UNKNOWN', employmentType = 'UNKNOWN' } = input.job;

    candidate.job = { ...input.job, remotePolicy, employmentType, url: link };
  }

  return candidate;
};
