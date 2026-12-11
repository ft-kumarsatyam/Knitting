// Reads what the scores need about the person looking for work: their approved profile, skills,
// experience and projects. The same four reads the job fit screen makes (components/job-fit-model.ts),
// for code that runs on the server. Only records marked "Approved for outreach" can count in a score,
// and a skill with no approval is still read so that it is recognised as a requirement.
import { readAll } from 'src/ai/crm';
import { type Candidate } from 'src/ai/scoring/types';
import { type CrmClient } from 'src/discovery/crm';

export const loadScoringCandidate = async (client: CrmClient): Promise<Candidate> => {
  const approved = { approvedForOutreach: true };
  const [profiles, skills, projects, experiences] = await Promise.all([
    readAll(client, 'candidateProfiles', { targetRoles: true, targetMarkets: true, targetSeniority: true, ...approved }),
    readAll(client, 'candidateSkills', { name: true, level: true, isLearning: true, showOnProfile: true, ...approved }),
    readAll(client, 'candidateProjects', { name: true, description: true, outcomes: true, ...approved }),
    readAll(client, 'candidateExperiences', { name: true, description: true, ...approved }),
  ]);

  return { profiles, skills, work: [...experiences, ...projects] };
};
