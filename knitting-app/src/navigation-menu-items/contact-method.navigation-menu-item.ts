import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineNavigationMenuItem({
  universalIdentifier: '5f1894fe-d2e9-4617-badd-d9f4b04671b4',
  type: NavigationMenuItemType.OBJECT,
  position: 1.1,
  targetObjectUniversalIdentifier: OBJECT_IDS.contactMethod,
});
