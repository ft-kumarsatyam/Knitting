import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { fetchJobFit } from 'src/components/job-fit-model';
import { JobFitView } from 'src/components/job-fit-view';

const records: Record<string, any[]> = {
  jobOpenings: [{ name: 'Backend Engineer', skills: ['TypeScript', 'Kafka'] }],
  candidateSkills: [{ name: 'TypeScript', level: 'ADVANCED', approvedForOutreach: true }],
};
// Reads only: a client with no mutation proves the panel changes nothing.
const client = {
  query: async (selection: any) => {
    const [name] = Object.keys(selection);

    return { [name]: { pageInfo: { hasNextPage: false }, edges: (records[name] ?? []).map((node) => ({ node })) } };
  },
};

describe('job fit panel', () => {
  it('shows each part and the missing skills', async () => {
    const fit = (await fetchJobFit(client, 'job-id'))!;
    const html = renderToStaticMarkup(createElement(JobFitView, { fit, onRefresh: () => undefined }));

    expect(html).toContain('Required skills: 22.5 of 45');
    expect(html).toContain('Resume readability: unknown');
    expect(html).toContain('Missing required skills: Kafka');
    expect(html).toContain('job-fit-v1');
  });
});
