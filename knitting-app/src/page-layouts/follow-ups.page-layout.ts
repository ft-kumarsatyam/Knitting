import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { FOLLOW_UPS_COMPONENT_ID, FOLLOW_UPS_PAGE_ID } from 'src/components/agent-ids';

export default definePageLayout({
  universalIdentifier: FOLLOW_UPS_PAGE_ID,
  name: 'Follow-ups',
  type: 'STANDALONE_PAGE',
  tabs: [
    {
      universalIdentifier: '0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c25',
      title: 'Follow-ups',
      position: 0,
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: '0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c26',
          title: 'Follow-ups',
          type: 'FRONT_COMPONENT',
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: FOLLOW_UPS_COMPONENT_ID },
        },
      ],
    },
  ],
});
