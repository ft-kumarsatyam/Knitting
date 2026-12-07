import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { NAVIGATION_FOLDER_ID, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineNavigationMenuItem({
  universalIdentifier: '31c6f6cb-66c6-4704-8f58-5a840d9e776d',
  type: NavigationMenuItemType.OBJECT,
  parentUniversalIdentifier: NAVIGATION_FOLDER_ID,
  position: 3,
  targetObjectUniversalIdentifier: OBJECT_IDS.candidateExperience,
});
