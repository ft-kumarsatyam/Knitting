import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { NAVIGATION_FOLDER_ID } from 'src/constants/universal-identifiers';

export default defineNavigationMenuItem({
  universalIdentifier: NAVIGATION_FOLDER_ID,
  type: NavigationMenuItemType.FOLDER,
  name: 'My profile',
  icon: 'IconUserCircle',
  position: 1.4,
});
