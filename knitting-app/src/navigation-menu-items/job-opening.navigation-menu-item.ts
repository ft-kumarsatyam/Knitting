import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineNavigationMenuItem({
  universalIdentifier: '3a22002b-916a-46e2-be6f-27f9dbd9d3f0',
  type: NavigationMenuItemType.OBJECT,
  position: -0.5,
  targetObjectUniversalIdentifier: OBJECT_IDS.jobOpening,
});
