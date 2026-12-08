import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { SOURCES_PAGE_ID } from 'src/components/screen-ids';

export default defineNavigationMenuItem({
  universalIdentifier: '47b1e9c3-a05d-4862-b3f7-90d6c2a81e54',
  type: NavigationMenuItemType.PAGE_LAYOUT,
  position: 1.082,
  name: 'Sources',
  icon: 'IconShieldCheck',
  pageLayoutUniversalIdentifier: SOURCES_PAGE_ID,
});
