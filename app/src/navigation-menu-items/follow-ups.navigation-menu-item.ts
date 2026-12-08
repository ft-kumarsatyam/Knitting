import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { FOLLOW_UPS_PAGE_ID } from 'src/components/agent-ids';

export default defineNavigationMenuItem({
  universalIdentifier: '0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c27',
  type: NavigationMenuItemType.PAGE_LAYOUT,
  position: 1.37,
  name: 'Follow-ups',
  icon: 'IconClockQuestion',
  pageLayoutUniversalIdentifier: FOLLOW_UPS_PAGE_ID,
});
