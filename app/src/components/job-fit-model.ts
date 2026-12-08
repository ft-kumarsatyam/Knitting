// Reads what the job fit score needs and works it out on screen. Nothing is stored or changed,
// so the score always reflects the facts as they are approved now.
import { type JobFit, scoreJobFit } from 'src/ai/scoring/job-fit';

type Reader = { query: (selection: any) => Promise<any> };

const readAll = async (client: Reader, plural: string, fields: object, filter: object = {}): Promise<any[]> => {
  const records: any[] = [];
  let after: string | undefined;

  do {
    const result = await client.query({
      [plural]: {
        __args: { first: 60, filter, ...(after ? { after } : {}) },
        totalCount: true,
        pageInfo: { hasNextPage: true, endCursor: true },
        edges: { node: { id: true, ...fields } },
      },
    });
    const page = result?.[plural];

    records.push(...(page?.edges ?? []).map((edge: any) => edge.node));
    after = page?.pageInfo?.hasNextPage ? page.pageInfo.endCursor : undefined;
  } while (after);

  return records;
};

export const fetchJobFit = async (client: Reader, jobId: string): Promise<JobFit | undefined> => {
  const [job] = await readAll(
    client,
    'jobOpenings',
    { name: true, description: true, skills: true, seniority: true },
    { id: { eq: jobId } },
  );
  const approved = { approvedForOutreach: true };
  const [profiles, skills, projects, experiences] = await Promise.all([
    readAll(client, 'candidateProfiles', { targetRoles: true, targetSeniority: true, ...approved }),
    // All skill names are read so unapproved ones are still recognised as requirements; only approved ones count.
    readAll(client, 'candidateSkills', { name: true, level: true, isLearning: true, showOnProfile: true, ...approved }),
    readAll(client, 'candidateProjects', { name: true, description: true, outcomes: true, ...approved }),
    readAll(client, 'candidateExperiences', { name: true, description: true, ...approved }),
  ]);

  return job && scoreJobFit({ profiles, skills, work: [...experiences, ...projects] }, job);
};
