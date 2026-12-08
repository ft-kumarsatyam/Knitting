import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { PIPELINE_ENTRY_FIELDS_VIEW_ID, PIPELINE_ENTRY_RECORD_PAGE_ID, PIPELINE_OUTCOME_COMPONENT_ID } from 'src/components/screen-ids';
import { OBJECT_IDS } from 'src/constants/universal-identifiers';

// Replaces the generated pipeline entry page, so it repeats the native tabs, as the draft page does.
export default definePageLayout({
  universalIdentifier: PIPELINE_ENTRY_RECORD_PAGE_ID,
  name: 'Pipeline entry record page',
  type: 'RECORD_PAGE',
  objectUniversalIdentifier: OBJECT_IDS.campaignContact,
  tabs: [
    {
      universalIdentifier: 'b42c8289-ed29-4f94-ad88-d28b66c7d865',
      title: 'Home',
      position: 10,
      icon: 'IconHome',
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: 'ba256ee8-4f9f-4327-804a-0f0eb3074df7',
          title: 'Outcome',
          type: 'FRONT_COMPONENT',
          position: { layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST, index: 0 },
          configuration: {
            configurationType: 'FRONT_COMPONENT',
            frontComponentUniversalIdentifier: PIPELINE_OUTCOME_COMPONENT_ID,
          },
        },
        {
          universalIdentifier: '07ccd0b0-c5f6-42c4-84d1-dff6aabb4cac',
          title: 'Fields',
          type: 'FIELDS',
          position: { layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST, index: 1 },
          configuration: {
            configurationType: 'FIELDS',
            viewUniversalIdentifier: PIPELINE_ENTRY_FIELDS_VIEW_ID,
            newFieldDefaultVisibility: true,
          },
        },
      ],
    },
    {
      universalIdentifier: '020d8b19-9ee2-4b58-8367-69fc6adec5f2',
      title: 'Timeline',
      position: 20,
      icon: 'IconTimelineEvent',
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: 'c865a946-60f3-430e-a7a7-1b06f575ce7c',
          title: 'Timeline',
          type: 'TIMELINE',
          configuration: { configurationType: 'TIMELINE' },
        },
      ],
    },
    {
      universalIdentifier: '4b5bd19f-3223-4446-bad5-aab2e5c07bb8',
      title: 'Tasks',
      position: 30,
      icon: 'IconCheckbox',
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: '0d7c3fad-d599-42be-a4d6-a88ff3cf7514',
          title: 'Tasks',
          type: 'TASKS',
          configuration: { configurationType: 'TASKS' },
        },
      ],
    },
    {
      universalIdentifier: '1d1c5455-9b73-4757-8a5b-d25b4b526750',
      title: 'Notes',
      position: 40,
      icon: 'IconNotes',
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: '520b91b5-b8b5-4b83-9a27-52686e8b6e6b',
          title: 'Notes',
          type: 'NOTES',
          configuration: { configurationType: 'NOTES' },
        },
      ],
    },
    {
      universalIdentifier: '2405a86e-85d6-46ac-83b7-ee2aebba3b44',
      title: 'Files',
      position: 50,
      icon: 'IconFiles',
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: 'b524f186-ecb7-4cc2-9319-ec0ca4a57ca1',
          title: 'Files',
          type: 'FILES',
          configuration: { configurationType: 'FILES' },
        },
      ],
    },
  ],
});
