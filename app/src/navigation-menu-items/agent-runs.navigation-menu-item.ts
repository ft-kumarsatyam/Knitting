import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { AGENT_RUNS_PAGE_ID } from 'src/components/agent-ids';

export default defineNavigationMenuItem({
  universalIdentifier: 'ca230ac6-2d61-468a-b687-da4c9d562b40',
  type: NavigationMenuItemType.PAGE_LAYOUT,
  position: 1.087,
  name: 'Agent runs',
  icon: 'IconRobot',
  pageLayoutUniversalIdentifier: AGENT_RUNS_PAGE_ID,
});
