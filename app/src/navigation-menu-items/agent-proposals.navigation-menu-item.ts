import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { AGENT_OBJECT_IDS } from 'src/constants/agent-identifiers';

export default defineNavigationMenuItem({
  universalIdentifier: '378de4ba-997a-4705-bc8e-3a0b901ec9ce',
  type: NavigationMenuItemType.OBJECT,
  position: 1.088,
  targetObjectUniversalIdentifier: AGENT_OBJECT_IDS.agentProposal,
});
