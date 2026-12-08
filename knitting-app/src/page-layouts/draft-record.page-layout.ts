import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { FACT_CHECK_COMPONENT_ID, REPLY_COMPONENT_ID } from 'src/components/agent-ids';
import { DRAFT_OUTCOME_COMPONENT_ID } from 'src/components/screen-ids';
import {
  DRAFT_EDITOR_COMPONENT_ID,
  DRAFT_RECORD_PAGE_ID,
  OBJECT_IDS,
  REVIEW_AND_SEND_COMPONENT_ID,
  VIEW_IDS,
} from 'src/constants/universal-identifiers';

// An app's own record page replaces the CRM's generated one, so it repeats the native tabs (Home to Files).
export default definePageLayout({
  universalIdentifier: DRAFT_RECORD_PAGE_ID,
  name: 'Draft record page',
  type: 'RECORD_PAGE',
  objectUniversalIdentifier: OBJECT_IDS.outreachMessage,
  tabs: [
    {
      universalIdentifier: 'dcd28089-66aa-4554-8402-ad6ac0c895e6',
      title: 'Home',
      position: 10,
      icon: 'IconHome',
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: '8a9d50df-65ab-488a-aa3c-0aee1b0b26a8',
          title: 'Review and send',
          type: 'FRONT_COMPONENT',
          position: { layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST, index: 0 },
          configuration: {
            configurationType: 'FRONT_COMPONENT',
            frontComponentUniversalIdentifier: REVIEW_AND_SEND_COMPONENT_ID,
          },
        },
        {
          universalIdentifier: '8dcc4e64-aa3c-4cde-83d3-6e794fb80d9f',
          title: 'Outcome',
          type: 'FRONT_COMPONENT',
          position: { layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST, index: 1 },
          configuration: {
            configurationType: 'FRONT_COMPONENT',
            frontComponentUniversalIdentifier: DRAFT_OUTCOME_COMPONENT_ID,
          },
        },
        // Replaces the native body field, which saves on Enter (DESIGN_SPEC 4.7).
        {
          universalIdentifier: 'b8f4c1a2-6d37-4a59-8e10-2c9a5f7d4e68',
          title: 'Draft',
          type: 'FRONT_COMPONENT',
          position: { layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST, index: 2 },
          configuration: {
            configurationType: 'FRONT_COMPONENT',
            frontComponentUniversalIdentifier: DRAFT_EDITOR_COMPONENT_ID,
          },
        },
        {
          universalIdentifier: '4d2378ad-32da-4b22-8f58-f5dbac84acb3',
          title: 'Fact check',
          type: 'FRONT_COMPONENT',
          position: { layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST, index: 3 },
          configuration: {
            configurationType: 'FRONT_COMPONENT',
            frontComponentUniversalIdentifier: FACT_CHECK_COMPONENT_ID,
          },
        },
        {
          universalIdentifier: '0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c19',
          title: 'Reply helper',
          type: 'FRONT_COMPONENT',
          position: { layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST, index: 4 },
          configuration: {
            configurationType: 'FRONT_COMPONENT',
            frontComponentUniversalIdentifier: REPLY_COMPONENT_ID,
          },
        },
        {
          universalIdentifier: '07f46fdc-210d-458b-bb1c-ac147412936e',
          title: 'Fields',
          type: 'FIELDS',
          position: { layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST, index: 5 },
          configuration: {
            configurationType: 'FIELDS',
            viewUniversalIdentifier: VIEW_IDS['draft-record-fields'],
            newFieldDefaultVisibility: true,
          },
        },
      ],
    },
    {
      universalIdentifier: '14dfc85d-ff6a-4dec-9718-be680257e29e',
      title: 'Timeline',
      position: 20,
      icon: 'IconTimelineEvent',
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: '3250cdbf-4d9a-4b30-8f2f-856bdde67f75',
          title: 'Timeline',
          type: 'TIMELINE',
          configuration: { configurationType: 'TIMELINE' },
        },
      ],
    },
    {
      universalIdentifier: 'b54639a9-0b24-447d-bec7-eb880669f74a',
      title: 'Tasks',
      position: 30,
      icon: 'IconCheckbox',
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: '8d33f36f-a252-4822-bf9a-5e784c75cbed',
          title: 'Tasks',
          type: 'TASKS',
          configuration: { configurationType: 'TASKS' },
        },
      ],
    },
    {
      universalIdentifier: '9ec3b33b-ceba-4a4f-b3ae-b7565e45f447',
      title: 'Notes',
      position: 40,
      icon: 'IconNotes',
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: '166e7eb4-45a7-4caa-b3fe-fc6e6c689462',
          title: 'Notes',
          type: 'NOTES',
          configuration: { configurationType: 'NOTES' },
        },
      ],
    },
    {
      universalIdentifier: '840529f7-d47d-4d50-b7e2-f2b168b35b30',
      title: 'Files',
      position: 50,
      icon: 'IconFiles',
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: '35ffff70-0ff9-4f88-bb83-e22f5bf9661f',
          title: 'Files',
          type: 'FILES',
          configuration: { configurationType: 'FILES' },
        },
      ],
    },
  ],
});
