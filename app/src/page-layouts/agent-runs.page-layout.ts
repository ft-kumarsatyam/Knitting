import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { AGENT_RUNS_COMPONENT_ID, AGENT_RUNS_PAGE_ID } from 'src/components/agent-ids';

export default definePageLayout({
  universalIdentifier: AGENT_RUNS_PAGE_ID,
  name: 'Agent runs',
  type: 'STANDALONE_PAGE',
  tabs: [
    {
      universalIdentifier: '55985c02-20af-47ab-97b1-3117a84746f2',
      title: 'Agent runs',
      position: 0,
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: '8bc10622-00db-40f7-97b3-5fe877ab5bb9',
          title: 'Agent runs',
          type: 'FRONT_COMPONENT',
          configuration: {
            configurationType: 'FRONT_COMPONENT',
            frontComponentUniversalIdentifier: AGENT_RUNS_COMPONENT_ID,
          },
        },
      ],
    },
  ],
});
