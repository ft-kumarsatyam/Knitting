import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { JOB_FIT_COMPONENT_ID, JOB_RECORD_FIELDS_VIEW_ID, JOB_RECORD_PAGE_ID } from 'src/components/screen-ids';
import { OBJECT_IDS } from 'src/constants/universal-identifiers';

// Replaces the generated job page to add the fit score, so it repeats the native tabs.
export default definePageLayout({
  universalIdentifier: JOB_RECORD_PAGE_ID,
  name: 'Job record page',
  type: 'RECORD_PAGE',
  objectUniversalIdentifier: OBJECT_IDS.jobOpening,
  tabs: [
    {
      universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4e01',
      title: 'Home',
      position: 10,
      icon: 'IconHome',
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4e02',
          title: 'Job fit',
          type: 'FRONT_COMPONENT',
          position: { layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST, index: 0 },
          configuration: {
            configurationType: 'FRONT_COMPONENT',
            frontComponentUniversalIdentifier: JOB_FIT_COMPONENT_ID,
          },
        },
        {
          universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4e03',
          title: 'Fields',
          type: 'FIELDS',
          position: { layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST, index: 1 },
          configuration: {
            configurationType: 'FIELDS',
            viewUniversalIdentifier: JOB_RECORD_FIELDS_VIEW_ID,
            newFieldDefaultVisibility: true,
          },
        },
      ],
    },
    {
      universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4e04',
      title: 'Timeline',
      position: 20,
      icon: 'IconTimelineEvent',
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4e05',
          title: 'Timeline',
          type: 'TIMELINE',
          configuration: { configurationType: 'TIMELINE' },
        },
      ],
    },
    {
      universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4e06',
      title: 'Tasks',
      position: 30,
      icon: 'IconCheckbox',
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4e07',
          title: 'Tasks',
          type: 'TASKS',
          configuration: { configurationType: 'TASKS' },
        },
      ],
    },
    {
      universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4e08',
      title: 'Notes',
      position: 40,
      icon: 'IconNotes',
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4e09',
          title: 'Notes',
          type: 'NOTES',
          configuration: { configurationType: 'NOTES' },
        },
      ],
    },
    {
      universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4e10',
      title: 'Files',
      position: 50,
      icon: 'IconFiles',
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4e11',
          title: 'Files',
          type: 'FILES',
          configuration: { configurationType: 'FILES' },
        },
      ],
    },
  ],
});
