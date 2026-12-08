import { definePageLayout, PageLayoutTabLayoutMode, PageLayoutWidgetVerticalListHeightBehavior } from 'twenty-sdk/define';

import { APPROVALS_HEADER_COMPONENT_ID, APPROVALS_PAGE_ID } from 'src/components/screen-ids';
import { SENDER_EMBED_URL } from 'src/components/sender-url';

// The sender's own pages (queue, review, send, sending controls, suppression list) inside the CRM, in the
// CRM's IFRAME widget (docs/SINGLE_SCREEN_DESIGN.md). The sender stays a separate service on its own origin
// with its own sign-in; it allows this frame only for the origin in its SENDER_FRAME_ANCESTOR setting.
export default definePageLayout({
  universalIdentifier: APPROVALS_PAGE_ID,
  name: 'Knitting approvals',
  type: 'STANDALONE_PAGE',
  tabs: [
    {
      universalIdentifier: 'c8667f04-fa3a-4e34-a841-c4d59f3b8688',
      title: 'Approvals',
      position: 0,
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: '805f8be7-3192-4547-91ad-f32d315dbac9',
          title: 'About approvals',
          type: 'FRONT_COMPONENT',
          position: { layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST, index: 0 },
          configuration: {
            configurationType: 'FRONT_COMPONENT',
            frontComponentUniversalIdentifier: APPROVALS_HEADER_COMPONENT_ID,
          },
        },
        {
          universalIdentifier: '90d6c5e3-e53f-429f-a5c8-b29c3fdf6346',
          title: 'Knitting sender',
          type: 'IFRAME',
          position: {
            layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
            index: 1,
            heightBehavior: PageLayoutWidgetVerticalListHeightBehavior.TAB_VIEWPORT,
          },
          configuration: { configurationType: 'IFRAME', url: SENDER_EMBED_URL },
        },
      ],
    },
  ],
});
