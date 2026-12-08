// The latest saved interview briefing of a company.
type QueryClient = { query: (selection: any) => Promise<any> };

export const fetchBriefing = async (client: QueryClient, companyId: string) => {
  const result = await client.query({
    companyResearches: {
      __args: { filter: { companyId: { eq: companyId } }, orderBy: [{ researchedAt: 'DescNullsLast' }], first: 1 },
      totalCount: true,
      edges: { node: { id: true, interviewBriefing: true, briefedAt: true } },
    },
  });
  const node = result?.companyResearches?.edges?.[0]?.node;

  return {
    briefing: (node?.interviewBriefing || undefined) as string | undefined,
    briefedAt: (node?.briefedAt || undefined) as string | undefined,
  };
};
