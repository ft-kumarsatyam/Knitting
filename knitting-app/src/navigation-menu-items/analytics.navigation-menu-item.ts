import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { ANALYTICS_PAGE_ID } from 'src/components/screen-ids';

export default defineNavigationMenuItem({
  universalIdentifier: '41083bf7-d35f-40d5-8361-fdabe63c4de5',
  type: NavigationMenuItemType.PAGE_LAYOUT,
  position: 1.09,
  name: 'Analytics',
  icon: 'IconChartBar',
  pageLayoutUniversalIdentifier: ANALYTICS_PAGE_ID,
});
