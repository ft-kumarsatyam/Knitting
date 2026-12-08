import { definePageLayoutTab, PageLayoutTabLayoutMode, STANDARD_PAGE_LAYOUT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { INTERVIEW_COMPONENT_ID } from 'src/components/agent-ids';

export default definePageLayoutTab({
  universalIdentifier: '0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c28',
  pageLayoutUniversalIdentifier: STANDARD_PAGE_LAYOUT_UNIVERSAL_IDENTIFIERS.companyRecordPage.universalIdentifier,
  title: 'Interview prep',
  position: 210,
  icon: 'IconMessages',
  layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
  widgets: [
    {
      universalIdentifier: '0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c29',
      title: 'Interview briefing',
      type: 'FRONT_COMPONENT',
      configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: INTERVIEW_COMPONENT_ID },
    },
  ],
});
