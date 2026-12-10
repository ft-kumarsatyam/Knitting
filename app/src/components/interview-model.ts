// The latest saved interview briefing of a company.
import { newestResearch } from 'src/ai/agent-note';
type QueryClient = { query: (selection: any) => Promise<any> };

export const fetchBriefing = async (client: QueryClient, companyId: string) => {
  const result = await client.query({
    companyResearches: {
      __args: { filter: { companyId: { eq: companyId } }, orderBy: [{ researchedAt: 'DescNullsLast' }], first: 25 },
      totalCount: true,
      edges: { node: { id: true, interviewBriefing: true, briefedAt: true, researchedAt: true, promptVersion: true } },
    },
  });
  // The briefing is kept on the owner's research, never on an agent note.
  const node = newestResearch<any>((result?.companyResearches?.edges ?? []).map((edge: { node: any }) => edge.node));

  return {
    briefing: (node?.interviewBriefing || undefined) as string | undefined,
    briefedAt: (node?.briefedAt || undefined) as string | undefined,
  };
};
