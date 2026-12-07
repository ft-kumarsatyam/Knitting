import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { NAVIGATION_FOLDER_ID, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineNavigationMenuItem({
  universalIdentifier: 'cfdf8d4d-e07e-46f2-9163-a164cb3d6d4d',
  type: NavigationMenuItemType.OBJECT,
  parentUniversalIdentifier: NAVIGATION_FOLDER_ID,
  position: 0,
  targetObjectUniversalIdentifier: OBJECT_IDS.candidateProfile,
});
