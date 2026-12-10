import { definePageLayoutTab, PageLayoutTabLayoutMode, STANDARD_PAGE_LAYOUT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { AGENT_START_COMPONENT_ID } from 'src/components/agent-ids';
import { COMPANY_RESEARCH_COMPONENT_ID } from 'src/constants/universal-identifiers';

// A "Knitting" tab added to the CRM's own company page (DESIGN_SPEC 4.3).
export default definePageLayoutTab({
  universalIdentifier: '00b72b52-7d0d-4b8e-9a52-4f3f9c0d8a11',
  pageLayoutUniversalIdentifier: STANDARD_PAGE_LAYOUT_UNIVERSAL_IDENTIFIERS.companyRecordPage.universalIdentifier,
  title: 'Knitting',
  position: 200,
  icon: 'IconListSearch',
  layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
  widgets: [
    {
      universalIdentifier: 'a7d1f2c4-3b96-4e05-8c4a-6f2e1b9d7c33',
      title: 'Research and drafting',
      type: 'FRONT_COMPONENT',
      position: { layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST, index: 0 },
      configuration: {
        configurationType: 'FRONT_COMPONENT',
        frontComponentUniversalIdentifier: COMPANY_RESEARCH_COMPONENT_ID,
      },
    },
    {
      universalIdentifier: '2af3687c-2b60-4af1-8cde-2aa05b3ebf29',
      title: 'Agent research run',
      type: 'FRONT_COMPONENT',
      position: { layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST, index: 1 },
      configuration: {
        configurationType: 'FRONT_COMPONENT',
        frontComponentUniversalIdentifier: AGENT_START_COMPONENT_ID,
      },
    },
  ],
});
