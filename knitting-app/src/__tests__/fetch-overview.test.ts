import { describe, expect, it, vi } from 'vitest';

import campaignContact from '../objects/campaign-contact.object';
import { fetchOverview, PIPELINE_STAGES } from '../utils/fetch-overview';

const clientReturning = (totalCount: (plural: string, filter: any) => number) => ({
  query: vi.fn(async (selection: any) => {
    const [plural] = Object.keys(selection);

    return { [plural]: { totalCount: totalCount(plural, selection[plural].__args.filter) } };
  }),
});

describe('fetchOverview', () => {
  it('lists the same stages as the pipeline object', () => {
    const stage = (campaignContact as any).config.fields.find((field: any) => field.name === 'stage');

    expect(PIPELINE_STAGES).toEqual(stage.options.map((option: any) => [option.value, option.label]));
  });

  it('hides attention items at zero and skips stage queries for an empty pipeline', async () => {
    const client = clientReturning((plural) => (plural === 'candidateSkills' ? 5 : 0));
    const data = await fetchOverview(client as any);

    expect(data.attention).toEqual([
      {
        label: 'Skills to confirm',
        objectNamePlural: 'candidateSkills',
        count: 5,
        listFilter: { filter: { level: { IS: ['NEEDS_CONFIRMATION'] } } },
      },
    ]);
    expect(data.stages).toEqual([]);
    expect(data.records).toHaveLength(3);
    expect(client.query).toHaveBeenCalledTimes(7);
  });

  it('counts every stage once the pipeline has entries', async () => {
    const client = clientReturning((plural, filter) => (filter.stage?.eq === 'SENT' ? 2 : 3));
    const data = await fetchOverview(client as any);

    expect(data.stages).toHaveLength(PIPELINE_STAGES.length);
    expect(data.stages.find((stage) => stage.label === 'Sent')?.count).toBe(2);
  });
});
