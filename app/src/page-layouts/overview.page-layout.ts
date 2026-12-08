import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { OVERVIEW_COMPONENT_ID, OVERVIEW_PAGE_ID } from 'src/constants/universal-identifiers';

export default definePageLayout({
  universalIdentifier: OVERVIEW_PAGE_ID,
  name: 'Knitting overview',
  type: 'STANDALONE_PAGE',
  tabs: [
    {
      universalIdentifier: '5ede04f6-ccf4-409e-beb3-1ab51aa0c476',
      title: 'Overview',
      position: 0,
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: 'a63cc095-2b0b-44bb-8976-03a196faf363',
          title: 'Overview',
          type: 'FRONT_COMPONENT',
          configuration: {
            configurationType: 'FRONT_COMPONENT',
            frontComponentUniversalIdentifier: OVERVIEW_COMPONENT_ID,
          },
        },
      ],
    },
  ],
});
