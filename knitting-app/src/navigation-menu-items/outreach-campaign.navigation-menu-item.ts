import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineNavigationMenuItem({
  universalIdentifier: 'efb05b56-69bc-4be3-89b3-34d96967db9f',
  type: NavigationMenuItemType.OBJECT,
  position: 1.3,
  targetObjectUniversalIdentifier: OBJECT_IDS.outreachCampaign,
});
