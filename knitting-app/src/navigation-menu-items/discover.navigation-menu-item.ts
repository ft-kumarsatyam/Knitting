import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { DISCOVER_PAGE_ID } from 'src/components/screen-ids';

export default defineNavigationMenuItem({
  universalIdentifier: 'bd05e9bc-e914-4889-87c6-24b9d68cd3bc',
  type: NavigationMenuItemType.PAGE_LAYOUT,
  position: 1.08,
  name: 'Discover',
  icon: 'IconRadar',
  pageLayoutUniversalIdentifier: DISCOVER_PAGE_ID,
});
