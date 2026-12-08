// Deduplication: compares candidates with what is already saved, and with each other.
// Pure: it decides what to create, and import.ts writes it. Existing values are never overwritten.
import { initialVerificationState, normalizeEmail } from 'src/contacts/address';
import { sanitizeCandidate, signalLine } from 'src/discovery/candidate';
import { type CrmSnapshot } from 'src/discovery/crm';
import { truncate } from 'src/discovery/text';
import {
  type Candidate,
  type MatchKind,
  type Part,
  type PreviewResult,
  type PreviewRow,
  type RecordRef,
} from 'src/discovery/types';
import { companyDomain, linkedInKind, linkKey } from 'src/discovery/urls';

type Entry = { id: string; label: string; deleted: boolean; pending: boolean };
type CompanyEntry = Entry & { nameKey: string; domain?: string; careersLink: boolean; signals: string; data?: any };
type PersonEntry = Entry & { nameKey: string; companyId?: string; profileKey?: string; emails: string[] };
type JobEntry = Entry & { titleKey: string; locationKey: string; companyId?: string; linkKey?: string; externalKey?: string };

type Found<TEntry> = { state: 'none' } | { state: 'exact' | 'possible' | 'deleted'; entry: TEntry };

export type Operations = {
  companies: { key: string; data: any }[];
  people: { key: string; data: any }[];
  contactMethods: { key: string; data: any }[];
  jobs: { key: string; data: any }[];
  companyUpdates: Map<string, { keys: string[]; data: any }>;
};

const words = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();

const LEGAL_SUFFIXES = /( (inc|llc|llp|ltd|limited|pvt|private|gmbh|corp|corporation))+$/;

export const companyNameKey = (name: string) => words(name).replace(LEGAL_SUFFIXES, '');

const personNameKey = (firstName: string, lastName: string) => words(`${firstName} ${lastName}`);

// Deleted records only count when nothing else matches.
const pick = <TEntry extends Entry>(entries: TEntry[], state: 'exact' | 'possible'): Found<TEntry> => {
  const entry = entries.find(({ deleted }) => !deleted) ?? entries[0];

  if (!entry) return { state: 'none' };

  return { state: entry.deleted ? 'deleted' : state, entry };
};

const buildIndex = (snapshot: CrmSnapshot) => {
  const companies: CompanyEntry[] = snapshot.companies.map((record) => ({
    id: record.id,
    label: record.name ?? '',
    deleted: Boolean(record.deletedAt),
    pending: false,
    nameKey: companyNameKey(record.name ?? ''),
    domain: companyDomain(record.domainName?.primaryLinkUrl),
    careersLink: Boolean(record.careersLink?.primaryLinkUrl),
    signals: record.hiringSignals ?? '',
  }));
  const people: PersonEntry[] = snapshot.people.map((record) => {
    const profile = [record.linkedinLink?.primaryLinkUrl, record.publicSourceLink?.primaryLinkUrl].find(
      // A shared team page is not a profile, so only personal profile links identify anyone.
      (url) => linkedInKind(url) === 'profile',
    );

    return {
      id: record.id,
      label: `${record.name?.firstName ?? ''} ${record.name?.lastName ?? ''}`.trim(),
      deleted: Boolean(record.deletedAt),
      pending: false,
      nameKey: personNameKey(record.name?.firstName ?? '', record.name?.lastName ?? ''),
      companyId: record.companyId ?? undefined,
      profileKey: linkKey(profile),
      emails: record.emails?.primaryEmail ? [normalizeEmail(record.emails.primaryEmail)] : [],
    };
  });
  const contactMethods = new Map<string, { personId?: string; deleted: boolean }>();

  for (const record of snapshot.contactMethods) {
    const address = normalizeEmail(record.name ?? '');

    if (address && (!contactMethods.has(address) || !record.deletedAt)) {
      contactMethods.set(address, { personId: record.personId ?? undefined, deleted: Boolean(record.deletedAt) });
    }
  }

  const jobs: JobEntry[] = snapshot.jobs.map((record) => ({
    id: record.id,
    label: record.name ?? '',
    deleted: Boolean(record.deletedAt),
    pending: false,
    titleKey: words(record.name ?? ''),
    locationKey: words(record.location ?? ''),
    companyId: record.companyId ?? undefined,
    linkKey: linkKey(record.jobLink?.primaryLinkUrl),
    externalKey: record.externalKey ?? undefined,
  }));

  return { companies, people, contactMethods, jobs };
};

type Index = ReturnType<typeof buildIndex>;

const findCompany = (index: Index, candidate: Candidate): Found<CompanyEntry> => {
  const { company } = candidate;

  if (!company) return { state: 'none' };

  if (company.id) {
    return pick(
      index.companies.filter(({ id }) => id === company.id),
      'exact',
    );
  }

  const domain = companyDomain(company.website);
  const nameKey = companyNameKey(company.name);
  const byDomain = domain ? index.companies.filter((entry) => entry.domain === domain) : [];

  if (byDomain.length > 0) return pick(byDomain, 'exact');
  if (!nameKey) return { state: 'none' };

  const byName = index.companies.filter((entry) => entry.nameKey === nameKey);
  const sameCompany = byName.filter((entry) => !domain || !entry.domain);

  if (sameCompany.length > 0) return pick(sameCompany, 'exact');
  if (byName.length > 0) return pick(byName, 'possible');

  return pick(
    index.companies.filter(
      (entry) =>
        !entry.deleted && entry.nameKey && (entry.nameKey.startsWith(`${nameKey} `) || nameKey.startsWith(`${entry.nameKey} `)),
    ),
    'possible',
  );
};

const findPerson = (index: Index, candidate: Candidate, companyId: string | undefined): Found<PersonEntry> => {
  const { person, email } = candidate;

  if (!person) return { state: 'none' };

  const profileKey = linkedInKind(person.profileUrl) === 'profile' ? linkKey(person.profileUrl) : undefined;

  if (profileKey) {
    const byProfile = index.people.filter((entry) => entry.profileKey === profileKey);

    if (byProfile.length > 0) return pick(byProfile, 'exact');
  }

  if (email) {
    const ownerId = index.contactMethods.get(email.address)?.personId;
    const byEmail = index.people.filter((entry) => entry.id === ownerId || entry.emails.includes(email.address));

    if (byEmail.length > 0) return pick(byEmail, 'exact');
  }

  const nameKey = personNameKey(person.firstName, person.lastName);
  const byName = index.people.filter((entry) => entry.nameKey === nameKey);
  const sameCompany = byName.filter(
    (entry) => entry.companyId === companyId && !(profileKey && entry.profileKey && entry.profileKey !== profileKey),
  );

  return sameCompany.length > 0 ? pick(sameCompany, 'exact') : pick(byName, 'possible');
};

const findJob = (index: Index, candidate: Candidate, companyId: string | undefined): Found<JobEntry> => {
  const { job } = candidate;

  if (!job) return { state: 'none' };

  const url = linkKey(job.url);
  const titleKey = words(job.title);
  const locationKey = words(job.location ?? '');

  if (job.externalKey) {
    const byKey = index.jobs.filter((entry) => entry.externalKey === job.externalKey);

    if (byKey.length > 0) return pick(byKey, 'exact');
  }

  // Two postings with different board identifiers are two vacancies, whatever else matches.
  const others = index.jobs.filter((entry) => !(job.externalKey && entry.externalKey));
  const byLink = url ? others.filter((entry) => entry.linkKey === url) : [];
  const byLinkAndTitle = byLink.filter((entry) => entry.titleKey === titleKey);

  if (byLinkAndTitle.length > 0) return pick(byLinkAndTitle, 'exact');
  if (byLink.length > 0) return pick(byLink, 'possible');

  const byTitle = others.filter(
    (entry) => companyId && entry.companyId === companyId && entry.titleKey === titleKey && entry.locationKey === locationKey,
  );
  const unmarked = byTitle.filter((entry) => !url && !job.externalKey && !entry.linkKey && !entry.externalKey);

  return unmarked.length > 0 ? pick(unmarked, 'exact') : pick(byTitle, 'possible');
};

const links = (url: string | undefined | null) => (url ? { primaryLinkUrl: url, primaryLinkLabel: '' } : undefined);

const defined = (data: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined && value !== ''));

const SIGNALS_LENGTH = 5000;

// Oldest lines are dropped first when the field grows too long.
const appendSignal = (signals: string, line: string) => {
  const lines = [...signals.split('\n').filter(Boolean), line];

  while (lines.length > 1 && lines.join('\n').length > SIGNALS_LENGTH) lines.shift();

  return truncate(lines.join('\n'), SIGNALS_LENGTH);
};

const FETCHED = (candidate: Candidate) => candidate.origin !== 'MANUAL' && candidate.origin !== 'CSV';

const rowKind = (candidate: Candidate): PreviewRow['kind'] => {
  if (candidate.funding) return 'funding';
  if (candidate.job) return 'job';

  return candidate.person ? 'person' : 'company';
};

const rowLabel = ({ job, person, company, funding }: Candidate) => {
  const personName = person ? `${person.firstName} ${person.lastName}`.trim() : '';
  const main = job?.title ?? personName;

  if (main) return company?.name ? `${main} · ${company.name}` : main;

  return company?.name || funding?.headline || 'Unnamed';
};

export type PlanOptions = {
  // In a preview, an unticked row must not make later rows look like duplicates of it.
  // In an import, every candidate was chosen by the owner, possible duplicates included.
  mode: 'preview' | 'import';
  newId?: () => string;
};

export const planImport = (
  inputs: Candidate[],
  snapshot: CrmSnapshot,
  { mode, newId = () => globalThis.crypto.randomUUID() }: PlanOptions,
): { preview: PreviewResult; operations: Operations } => {
  const index = buildIndex(snapshot);
  const operations: Operations = {
    companies: [],
    people: [],
    contactMethods: [],
    jobs: [],
    companyUpdates: new Map(),
  };

  const rows = inputs.map((input): PreviewRow => {
    const { candidate, problems, notes } = sanitizeCandidate(input);
    const row: PreviewRow = {
      key: candidate.key,
      kind: rowKind(candidate),
      label: rowLabel(candidate),
      match: 'NOT_IMPORTABLE',
      adds: [],
      selectedByDefault: false,
      notes: [...notes, ...problems],
      candidate,
    };

    if (problems.length > 0) return row;

    const company = findCompany(index, candidate);

    if (candidate.company?.id && company.state === 'none') {
      row.notes.push('The chosen company no longer exists.');
      return row;
    }

    const companyId = company.state === 'exact' ? company.entry.id : undefined;
    const person = findPerson(index, candidate, companyId);
    const job = findJob(index, candidate, companyId);
    const primary: Found<CompanyEntry | PersonEntry | JobEntry> = candidate.job ? job : candidate.person ? person : company;
    const primaryName = candidate.job ? 'jobOpening' : candidate.person ? 'person' : 'company';

    const match: Record<string, MatchKind> = {
      none: 'NEW',
      exact: 'EXISTS',
      deleted: 'EXISTS',
      possible: 'POSSIBLE_DUPLICATE',
    };

    row.match = match[primary.state];

    if (primary.state !== 'none' && !primary.entry.pending && !primary.entry.deleted) {
      row.matched = { objectNameSingular: primaryName, id: primary.entry.id, label: primary.entry.label } as RecordRef;
    } else if (primary.state !== 'none' && primary.entry.pending) {
      row.notes.push('Same as an earlier row.');
    }

    if (primary.state === 'deleted') {
      row.notes.push(`"${primary.entry.label}" was deleted in Knitting, so it is not added again.`);
      return row;
    }

    if (primary.state === 'possible') {
      row.notes.push(`Possible duplicate of ${primary.entry.label}.`);
    }

    // A person or job at a company that only looks like a saved one is also for the owner to decide.
    if (primary.state === 'none' && company.state === 'possible' && (candidate.person || candidate.job)) {
      row.match = 'POSSIBLE_DUPLICATE';
      row.notes.push(`The company may be ${company.entry.label}.`);
    }

    if (primary.state === 'none' && candidate.job && person.state === 'possible') {
      row.match = 'POSSIBLE_DUPLICATE';
      row.notes.push(`The person may be ${person.entry.label}.`);
    }

    // In a preview a doubtful row is unticked: plan what it would add, but remember none of it.
    const remember = mode === 'import' || row.match !== 'POSSIBLE_DUPLICATE';
    const adds: Part[] = [];
    const { provenance } = candidate;
    const signal = signalLine(candidate);
    let linkedCompanyId = companyId;

    if (candidate.company && (company.state === 'none' || company.state === 'possible')) {
      // When the row's main record exists, an unclear company is left alone.
      const createCompany = candidate.person || candidate.job ? primary.state !== 'exact' : true;

      if (createCompany) {
        const id = newId();
        const { name, website, linkedinUrl, careersUrl } = candidate.company;
        const domain = companyDomain(website);
        const data = defined({
          id,
          name,
          domainName: links(domain && `https://${domain}`),
          linkedinLink: links(linkedinUrl),
          careersLink: links(careersUrl),
          sourceLink: links(provenance.sourceUrl),
          retrievedAt: provenance.retrievedAt,
          evidenceSnippet: provenance.evidence,
          hiringSignals: signal,
        });

        adds.push('company');
        if (signal) adds.push('signal');
        linkedCompanyId = id;

        if (remember) {
          operations.companies.push({ key: candidate.key, data });
          index.companies.push({
            id,
            label: name,
            deleted: false,
            pending: true,
            nameKey: companyNameKey(name),
            domain,
            careersLink: Boolean(careersUrl),
            signals: signal ?? '',
            data,
          });
        }
      }
    } else if (company.state === 'deleted') {
      row.notes.push(`The company "${company.entry.label}" was deleted in Knitting and is not linked.`);
    } else if (company.state === 'exact') {
      const entry = company.entry;
      const careersUrl = entry.careersLink ? undefined : candidate.company?.careersUrl;
      const marker = provenance.sourceUrl ?? signal;
      const addSignal = signal !== undefined && marker !== undefined && !entry.signals.includes(marker!);

      if (addSignal) adds.push('signal');

      if (remember && (addSignal || careersUrl)) {
        if (careersUrl) entry.careersLink = true;
        if (addSignal) entry.signals = appendSignal(entry.signals, signal!);

        const changes = defined({
          careersLink: links(careersUrl),
          hiringSignals: addSignal ? entry.signals : undefined,
        });

        if (entry.pending) {
          Object.assign(entry.data, changes);
        } else {
          const update = operations.companyUpdates.get(entry.id) ?? { keys: [], data: {} };

          update.keys.push(candidate.key);
          update.data = { ...update.data, ...changes };
          operations.companyUpdates.set(entry.id, update);
        }
      }
    }

    let personId = person.state === 'exact' ? person.entry.id : undefined;

    if (candidate.person && (person.state === 'none' || person.state === 'possible')) {
      const { firstName, lastName, title, profileUrl, relevance } = candidate.person;
      const isProfile = linkedInKind(profileUrl) === 'profile';

      personId = newId();
      adds.push('person');

      if (remember) {
        operations.people.push({
          key: candidate.key,
          data: defined({
            id: personId,
            name: { firstName, lastName },
            companyId: linkedCompanyId,
            jobTitle: title,
            linkedinLink: links(isProfile ? profileUrl : undefined),
            publicSourceLink: links(provenance.sourceUrl),
            sourceRetrievedAt: provenance.retrievedAt,
            evidenceSnippet: provenance.evidence,
            relevanceRationale: relevance,
          }),
        });
        index.people.push({
          id: personId,
          label: `${firstName} ${lastName}`.trim(),
          deleted: false,
          pending: true,
          nameKey: personNameKey(firstName, lastName),
          companyId: linkedCompanyId,
          profileKey: isProfile ? linkKey(profileUrl) : undefined,
          emails: [],
        });
      }
    }

    if (candidate.email && personId) {
      const { address, source } = candidate.email;
      const saved = index.contactMethods.get(address);

      if (!saved) {
        adds.push('email');

        if (remember) {
          operations.contactMethods.push({
            key: candidate.key,
            data: defined({
              id: newId(),
              name: address,
              methodType: 'EMAIL',
              personId,
              source,
              sourceLink: links(provenance.sourceUrl),
              discoveredAt: provenance.retrievedAt,
              evidenceSnippet: provenance.evidence,
              verificationState: initialVerificationState(address),
            }),
          });
          index.contactMethods.set(address, { personId, deleted: false });
        }
      } else if (saved.deleted) {
        row.notes.push('This address was deleted in Knitting and is not added again.');
      } else if (saved.personId !== personId) {
        row.notes.push('This address is already saved for someone else.');
      }
    }

    if (candidate.job && (job.state === 'none' || job.state === 'possible')) {
      const { title, url, location, remotePolicy, employmentType, salaryRange } = candidate.job;
      const { description, atsProvider, externalKey, postedAt, expiresAt } = candidate.job;
      const id = newId();

      adds.push('job');

      if (remember) {
        operations.jobs.push({
          key: candidate.key,
          data: defined({
            id,
            name: title,
            companyId: linkedCompanyId,
            jobLink: links(url),
            location,
            remotePolicy,
            employmentType,
            salaryRange,
            description,
            atsProvider,
            externalKey,
            postedAt,
            expiresAt,
            listingState: FETCHED(candidate) ? 'ACTIVE' : 'UNKNOWN',
            firstSeenAt: provenance.retrievedAt,
            lastCheckedAt: provenance.retrievedAt,
            sourceLink: links(provenance.sourceUrl),
            evidenceSnippet: provenance.evidence,
          }),
        });
        index.jobs.push({
          id,
          label: title,
          deleted: false,
          pending: true,
          titleKey: words(title),
          locationKey: words(location ?? ''),
          companyId: linkedCompanyId,
          linkKey: linkKey(url),
          externalKey,
        });
      }
    }

    row.adds = adds;
    row.selectedByDefault = adds.length > 0 && row.match !== 'POSSIBLE_DUPLICATE';

    return row;
  });

  const count = (match: MatchKind) => rows.filter((row) => row.match === match).length;

  return {
    preview: {
      rows,
      summary: {
        found: rows.length,
        new: count('NEW'),
        existing: count('EXISTS'),
        possible: count('POSSIBLE_DUPLICATE'),
        notImportable: count('NOT_IMPORTABLE'),
      },
      notices: [],
    },
    operations,
  };
};
