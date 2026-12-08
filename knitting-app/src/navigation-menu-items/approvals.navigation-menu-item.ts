import { defineNavigationMenuItem, NavigationMenuItemType } from 'twenty-sdk/define';

import { APPROVALS_PAGE_ID } from 'src/components/screen-ids';

// DESIGN_SPEC section 5: Approvals second, after Overview. Now a page inside the CRM, not a link out.
export default defineNavigationMenuItem({
  universalIdentifier: '208930f9-6462-4e8e-bd06-c96d1de1a77e',
  type: NavigationMenuItemType.PAGE_LAYOUT,
  position: -0.5,
  name: 'Approvals',
  icon: 'IconChecklist',
  pageLayoutUniversalIdentifier: APPROVALS_PAGE_ID,
});
