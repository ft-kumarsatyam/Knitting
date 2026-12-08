import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { SHORTLIST_COMPONENT_ID, SHORTLIST_PAGE_ID } from 'src/components/agent-ids';

export default definePageLayout({
  universalIdentifier: SHORTLIST_PAGE_ID,
  name: 'Morning shortlist',
  type: 'STANDALONE_PAGE',
  tabs: [
    {
      universalIdentifier: '0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c13',
      title: 'Morning shortlist',
      position: 0,
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: '0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c14',
          title: 'Morning shortlist',
          type: 'FRONT_COMPONENT',
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: SHORTLIST_COMPONENT_ID },
        },
      ],
    },
  ],
});
