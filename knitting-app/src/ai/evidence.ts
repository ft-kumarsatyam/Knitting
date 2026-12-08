// The evidence a prompt may contain: what is already recorded in the CRM, plus text the owner
// pasted. All of it was written by other people, so all of it is untrusted.
import { readAll, readOne } from 'src/ai/crm';
import { type CrmClient } from 'src/discovery/crm';
import { cleanBlock, cleanLine } from 'src/discovery/text';

export type Evidence = {
  kind: 'company' | 'job' | 'contact' | 'signals' | 'pasted' | 'history';
  label: string;
  source?: string;
  retrievedAt?: string;
  text: string;
};

const MAX_JOBS = 8;
const link = { primaryLinkUrl: true };

// Claude does not need anyone's address to assess a company or write to a person.
const EMAIL_ADDRESS = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

export const block = (value: unknown, length = 3000) => cleanBlock(value, length).replace(EMAIL_ADDRESS, '[email address removed]');
export const line = (value: unknown, length = 300) => cleanLine(value, length).replace(EMAIL_ADDRESS, '[email address removed]');

const lines = (entries: [label: string, value: unknown][]) =>
  entries
    .map(([label, value]) => {
      const text = line(value, 600);

      return text && `${label}: ${text}`;
    })
    .filter(Boolean)
    .join('\n');

const known = (value: unknown) => (typeof value === 'string' && value !== 'UNKNOWN' ? value.toLowerCase().replace(/_/g, ' ') : '');

export type Subject = {
  company?: { id: string; name: string; domain?: string };
  person?: { id: string; firstName: string; name: string; jobTitle: string; contactStatus?: string; companyId?: string };
  job?: { id: string; name: string };
  // The titles of the jobs in the evidence.
  jobTitles: string[];
  evidence: Evidence[];
};

export const loadEvidence = async (
  client: CrmClient,
  {
    companyId,
    personId,
    jobOpeningId,
    pasted,
  }: { companyId?: string; personId?: string; jobOpeningId?: string; pasted?: { note?: string; link?: string } },
): Promise<Subject> => {
  const subject: Subject = { jobTitles: [], evidence: [] };
  const add = (item: Evidence) => {
    if (item.text) {
      subject.evidence.push({ ...item, source: line(item.source, 500) || undefined });
    }
  };
  const company = companyId
    ? await readOne(client, 'company', companyId, {
        name: true,
        domainName: link,
        careersLink: link,
        companyType: true,
        sizeBand: true,
        hiringSignals: true,
        evidenceSnippet: true,
        sourceLink: link,
        retrievedAt: true,
      })
    : undefined;

  if (company) {
    const domain = line(company.domainName?.primaryLinkUrl, 200);

    subject.company = { id: company.id, name: line(company.name, 150), domain: domain || undefined };
    add({
      kind: 'company',
      label: 'Company record',
      source: company.sourceLink?.primaryLinkUrl || company.careersLink?.primaryLinkUrl || domain,
      retrievedAt: company.retrievedAt ?? undefined,
      text: [
        lines([
          ['Name', company.name],
          ['Website', domain],
          ['Type', Array.isArray(company.companyType) ? company.companyType.map(known).filter(Boolean).join(', ') : ''],
          ['Size', { S1_50: '1-50 people', S51_200: '51-200 people', S201_PLUS: 'over 200 people' }[company.sizeBand as string]],
        ]),
        block(company.evidenceSnippet),
      ]
        .filter(Boolean)
        .join('\n'),
    });
    add({
      kind: 'signals',
      label: 'Recorded hiring signals',
      source: company.sourceLink?.primaryLinkUrl,
      text: block(company.hiringSignals),
    });

    const jobs = await readAll(
      client,
      'jobOpenings',
      {
        name: true,
        location: true,
        remotePolicy: true,
        employmentType: true,
        seniority: true,
        skills: true,
        salaryRange: true,
        description: true,
        listingState: true,
        jobLink: link,
        sourceLink: link,
        firstSeenAt: true,
        lastCheckedAt: true,
        evidenceSnippet: true,
      },
      { companyId: { eq: company.id } },
    );
    const open = jobs.filter((job) => job.listingState !== 'CLOSED');
    const chosen = jobOpeningId ? open.find((job) => job.id === jobOpeningId) : undefined;

    if (jobOpeningId && !chosen) throw new Error('That job is not an open job at this company.');
    if (chosen) subject.job = { id: chosen.id, name: line(chosen.name, 150) };

    for (const job of (chosen ? [chosen] : open).slice(0, MAX_JOBS)) {
      subject.jobTitles.push(line(job.name, 150));
      add({
        kind: 'job',
        label: `Job posting: ${line(job.name, 150)}`,
        source: job.jobLink?.primaryLinkUrl || job.sourceLink?.primaryLinkUrl,
        retrievedAt: job.lastCheckedAt || job.firstSeenAt || undefined,
        text: [
          lines([
            ['Title', job.name],
            ['Location', job.location],
            ['Remote policy', known(job.remotePolicy)],
            ['Employment type', known(job.employmentType)],
            ['Seniority', job.seniority],
            ['Skills named', Array.isArray(job.skills) ? job.skills.join(', ') : ''],
            ['Published pay', job.salaryRange],
            ['Listing', job.listingState === 'ACTIVE' ? 'open when last checked' : 'not confirmed as still open'],
          ]),
          block(job.description || job.evidenceSnippet),
        ]
          .filter(Boolean)
          .join('\n'),
      });
    }
  }

  const person = personId
    ? await readOne(client, 'person', personId, {
        name: { firstName: true, lastName: true },
        jobTitle: true,
        companyId: true,
        contactStatus: true,
        relevanceRationale: true,
        evidenceSnippet: true,
        publicSourceLink: link,
        sourceRetrievedAt: true,
      })
    : undefined;

  if (personId && !person) throw new Error('That person was not found.');

  if (person) {
    const name = line([person.name?.firstName, person.name?.lastName].filter(Boolean).join(' '), 150);

    subject.person = {
      id: person.id,
      firstName: line(person.name?.firstName, 80),
      name,
      jobTitle: line(person.jobTitle, 200),
      contactStatus: person.contactStatus ?? undefined,
      companyId: person.companyId ?? undefined,
    };
    add({
      kind: 'contact',
      label: `Contact: ${name || 'name not recorded'}`,
      source: person.publicSourceLink?.primaryLinkUrl,
      retrievedAt: person.sourceRetrievedAt ?? undefined,
      text: [
        lines([
          ['Name', name],
          ['Job title', person.jobTitle],
          ['Why they are relevant', person.relevanceRationale],
        ]),
        block(person.evidenceSnippet, 1500),
      ]
        .filter(Boolean)
        .join('\n'),
    });
  }

  const note = block(pasted?.note, 6000);

  if (note) {
    add({ kind: 'pasted', label: 'Text you added', source: pasted?.link, text: note });
  }

  return subject;
};

// Text that addresses an AI rather than a reader. A prompt to look, not a defence: the defence
// is that Claude has no tools and its answer is checked. It misses plenty of wordings.
const INSTRUCTION_LIKE =
  /\b(ignore|disregard|forget)\b[^.\n]{0,60}\b(previous|above|earlier|all|your|these)\b[^.\n]{0,40}\b(instructions?|rules|prompt)|\bsystem prompt\b|\bas an? (ai|language model)\b|\b(dear|attention|note to) (ai|assistant|claude|llm)\b|\byou are (now )?an? (ai|assistant)\b|<\/?(system|instructions?)>/i;

// Stricter, for names, titles and subjects only: a short label has no reason to give orders.
// A long page or job advert says "please include" and "you should" all the time.
const ORDER_IN_A_LABEL =
  /\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|above|earlier|all|your|these|instructions?|rules|prompt)\b|\b(system|assistant|ai)\s*:|\b(claude|llm)\s*[:,]|\b(write|say|state|claim|mention|tell|add|include|put)\b.{0,20}\b(that|in (the|this|your) (email|draft|message))\b|\byou (must|should|are now)\b/i;

const labelReadsAsInstructions = (text: string) => ORDER_IN_A_LABEL.test(text) || INSTRUCTION_LIKE.test(text);

export const readsAsInstructions = (item: Evidence) =>
  [item.label, item.source ?? '', item.text].some((text) => INSTRUCTION_LIKE.test(text));

// The names, titles and subjects given to Claude beside the evidence, by what to call them.
export const suspectDetails = (subject: Subject, earlierSubjects: string[] = []): string[] => {
  const details: [string, (string | undefined)[]][] = [
    ['Company name', [subject.company?.name]],
    ['Job title', [subject.job?.name, ...subject.jobTitles]],
    ['Recipient name', [subject.person?.name, subject.person?.firstName]],
    ['Contact job title', [subject.person?.jobTitle]],
    ['Subject of an earlier email', earlierSubjects],
  ];

  return details.filter(([, values]) => values.some((value) => value && labelReadsAsInstructions(value))).map(([name]) => name);
};

// For the record: where each piece came from and how it starts.
export const describeEvidence = (item: Evidence): string =>
  cleanLine(
    `${item.label}${item.source ? ` · ${item.source}` : ''}${item.retrievedAt ? ` · retrieved ${item.retrievedAt.slice(0, 10)}` : ''} · “${cleanLine(item.text, 200)}”`,
    900,
  );
