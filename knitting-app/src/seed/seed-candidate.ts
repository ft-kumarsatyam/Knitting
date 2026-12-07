import { type CoreApiClient } from 'twenty-client-sdk/core';

import { buildProjectSeed, buildSkillSeed, PROFILE_SEED } from 'src/seed/candidate-seed';

// Does nothing once a profile exists, so a retry never overwrites the owner's edits.
export const seedCandidate = async (client: CoreApiClient) => {
  const existing: any = await client.query({
    candidateProfiles: { __args: { first: 1 }, edges: { node: { id: true } } },
  } as any);

  if (existing.candidateProfiles.edges.length > 0) {
    return { seeded: false };
  }

  const created: any = await client.mutation({
    createCandidateProfile: { __args: { data: PROFILE_SEED }, id: true },
  } as any);
  const profileId: string = created.createCandidateProfile.id;

  await client.mutation({
    createCandidateSkills: {
      __args: { data: buildSkillSeed(profileId), upsert: true },
      id: true,
    },
  } as any);

  await client.mutation({
    createCandidateProject: { __args: { data: buildProjectSeed(profileId) }, id: true },
  } as any);

  return { seeded: true };
};
