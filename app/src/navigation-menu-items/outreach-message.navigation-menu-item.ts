import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineNavigationMenuItem({
  universalIdentifier: '96ffb181-9754-4df4-913f-c24d41cb15d7',
  type: NavigationMenuItemType.OBJECT,
  position: 1.35,
  targetObjectUniversalIdentifier: OBJECT_IDS.outreachMessage,
});
