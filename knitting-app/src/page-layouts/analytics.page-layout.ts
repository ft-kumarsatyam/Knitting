import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { ANALYTICS_COMPONENT_ID, ANALYTICS_PAGE_ID } from 'src/components/screen-ids';

export default definePageLayout({
  universalIdentifier: ANALYTICS_PAGE_ID,
  name: 'Knitting analytics',
  type: 'STANDALONE_PAGE',
  tabs: [
    {
      universalIdentifier: '55735597-713e-4759-84a0-042193c0d0ce',
      title: 'Analytics',
      position: 0,
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: 'a763c7a1-fa92-4ebc-a4c6-79aa2cd2c88f',
          title: 'Analytics',
          type: 'FRONT_COMPONENT',
          configuration: {
            configurationType: 'FRONT_COMPONENT',
            frontComponentUniversalIdentifier: ANALYTICS_COMPONENT_ID,
          },
        },
      ],
    },
  ],
});
