import { CoreApiClient } from 'twenty-client-sdk/core';
import { describe, expect, it } from 'vitest';

import { seedCandidate } from 'src/seed/seed-candidate';
import { fetchOverview, PIPELINE_STAGES } from 'src/utils/fetch-overview';

const client = new CoreApiClient();
const query = (selection: object): Promise<any> => client.query(selection as any);
const mutate = (selection: object): Promise<any> => client.mutation(selection as any);

const waitFor = async <TValue>(read: () => Promise<TValue>, isDone: (value: TValue) => boolean) => {
  let value = await read();

  for (let attempt = 0; attempt < 60 && !isDone(value); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    value = await read();
  }

  return value;
};

describe('Knitting on a running server', () => {
  it('seeds the profile once', async () => {
    await seedCandidate(client);
    expect(await seedCandidate(client)).toEqual({ seeded: false });

    const result = await query({ candidateSkills: { __args: { first: 1 }, totalCount: true } });

    expect(result.candidateSkills.totalCount).toBeGreaterThan(40);
  });

  it('links a company, job, person, contact method and pipeline entry', async () => {
    const stamp = Date.now();
    const create = async (type: string, data: object) =>
      (await mutate({ [`create${type}`]: { __args: { data }, id: true } }))[`create${type}`].id;

    const companyId = await create('Company', { name: `Test company ${stamp}` });
    const personId = await create('Person', { companyId, name: { firstName: 'Test', lastName: 'Person' } });
    const jobOpeningId = await create('JobOpening', { name: 'Backend Engineer', companyId });
    const campaignId = await create('OutreachCampaign', { name: `Campaign ${stamp}` });
    const contactMethodId = await create('ContactMethod', {
      name: `Guess.${stamp}@Example.com`,
      personId,
      source: 'PATTERN_GUESS',
      verificationState: 'VALID',
    });
    const entryId = await create('CampaignContact', {
      name: 'Entry',
      campaignId,
      companyId,
      personId,
      jobOpeningId,
    });

    const { campaignContact } = await query({
      campaignContact: {
        __args: { filter: { id: { eq: entryId } } },
        stage: true,
        jobOpening: { company: { id: true } },
        person: { contactMethods: { edges: { node: { id: true } } } },
      },
    });

    expect(campaignContact.stage).toBe('RESEARCHING');
    expect(campaignContact.jobOpening.company.id).toBe(companyId);
    expect(campaignContact.person.contactMethods.edges[0].node.id).toBe(contactMethodId);

    const corrected = await waitFor(
      async () =>
        (
          await query({
            contactMethod: {
              __args: { filter: { id: { eq: contactMethodId } } },
              name: true,
              verificationState: true,
            },
          })
        ).contactMethod,
      (record) => record.verificationState === 'UNVERIFIED',
    );

    expect(corrected).toMatchObject({
      name: `guess.${stamp}@example.com`,
      verificationState: 'UNVERIFIED',
    });
  });

  it('counts records for the overview', async () => {
    const data = await fetchOverview(client);

    expect(data.records).toHaveLength(3);
    expect(data.stages).toHaveLength(PIPELINE_STAGES.length);
    expect(data.records.every(({ count }) => typeof count === 'number')).toBe(true);
  });
});
