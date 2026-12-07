import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { NAVIGATION_FOLDER_ID, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineNavigationMenuItem({
  universalIdentifier: '6a8087e1-00d5-478c-bf1a-71391997fb92',
  type: NavigationMenuItemType.OBJECT,
  parentUniversalIdentifier: NAVIGATION_FOLDER_ID,
  position: 2,
  targetObjectUniversalIdentifier: OBJECT_IDS.candidateProject,
});
