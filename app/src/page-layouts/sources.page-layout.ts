import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { SOURCES_COMPONENT_ID, SOURCES_PAGE_ID } from 'src/components/screen-ids';

export default definePageLayout({
  universalIdentifier: SOURCES_PAGE_ID,
  name: 'Sources',
  type: 'STANDALONE_PAGE',
  tabs: [
    {
      universalIdentifier: '6e0d2b94-8c47-4a1f-95d3-7b2a0f6c84e1',
      title: 'Sources',
      position: 0,
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: 'd39a5c71-2e86-4f04-a7b9-1c48e0d5f326',
          title: 'Sources',
          type: 'FRONT_COMPONENT',
          configuration: {
            configurationType: 'FRONT_COMPONENT',
            frontComponentUniversalIdentifier: SOURCES_COMPONENT_ID,
          },
        },
      ],
    },
  ],
});
