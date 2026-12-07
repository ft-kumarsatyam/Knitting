import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { NAVIGATION_FOLDER_ID, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineNavigationMenuItem({
  universalIdentifier: 'ac1b7100-162d-4947-b818-e76340e0a6a9',
  type: NavigationMenuItemType.OBJECT,
  parentUniversalIdentifier: NAVIGATION_FOLDER_ID,
  position: 4,
  targetObjectUniversalIdentifier: OBJECT_IDS.candidateEducation,
});
