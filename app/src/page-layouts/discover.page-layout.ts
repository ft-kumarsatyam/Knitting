import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { DISCOVER_COMPONENT_ID, DISCOVER_PAGE_ID } from 'src/components/screen-ids';

export default definePageLayout({
  universalIdentifier: DISCOVER_PAGE_ID,
  name: 'Discover',
  type: 'STANDALONE_PAGE',
  tabs: [
    {
      universalIdentifier: '45ef5f81-0cc8-4081-a4bc-16365429c3da',
      title: 'Discover',
      position: 0,
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: '480a5d97-a1f7-4fd2-9172-a6ca9b76ad67',
          title: 'Discover',
          type: 'FRONT_COMPONENT',
          configuration: {
            configurationType: 'FRONT_COMPONENT',
            frontComponentUniversalIdentifier: DISCOVER_COMPONENT_ID,
          },
        },
      ],
    },
  ],
});
