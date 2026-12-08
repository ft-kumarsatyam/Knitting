import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineNavigationMenuItem({
  universalIdentifier: '28c53dd7-01f5-43d2-bddd-e5bc90735d19',
  type: NavigationMenuItemType.OBJECT,
  position: 1.2,
  targetObjectUniversalIdentifier: OBJECT_IDS.campaignContact,
});
