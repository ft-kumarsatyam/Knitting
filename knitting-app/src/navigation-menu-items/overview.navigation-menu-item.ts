import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { OVERVIEW_PAGE_ID } from 'src/constants/universal-identifiers';

export default defineNavigationMenuItem({
  universalIdentifier: '92edf974-e7fd-4603-bb41-0a380a59d83b',
  type: NavigationMenuItemType.PAGE_LAYOUT,
  position: -1,
  name: 'Overview',
  icon: 'IconLayoutDashboard',
  pageLayoutUniversalIdentifier: OVERVIEW_PAGE_ID,
});
