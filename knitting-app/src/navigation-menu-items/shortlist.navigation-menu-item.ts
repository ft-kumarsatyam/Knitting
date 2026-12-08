import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { SHORTLIST_PAGE_ID } from 'src/components/agent-ids';

export default defineNavigationMenuItem({
  universalIdentifier: '0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c15',
  type: NavigationMenuItemType.PAGE_LAYOUT,
  position: 1.085,
  name: 'Morning shortlist',
  icon: 'IconSunrise',
  pageLayoutUniversalIdentifier: SHORTLIST_PAGE_ID,
});
