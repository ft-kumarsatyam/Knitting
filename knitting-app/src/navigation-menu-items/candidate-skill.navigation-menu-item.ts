import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { NAVIGATION_FOLDER_ID, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineNavigationMenuItem({
  universalIdentifier: 'ec6c217e-4333-4465-99ca-2fc2daa86641',
  type: NavigationMenuItemType.OBJECT,
  parentUniversalIdentifier: NAVIGATION_FOLDER_ID,
  position: 1,
  targetObjectUniversalIdentifier: OBJECT_IDS.candidateSkill,
});
