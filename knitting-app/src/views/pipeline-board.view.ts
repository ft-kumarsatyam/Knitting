import { defineView, ViewType } from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS, VIEW_IDS } from 'src/constants/universal-identifiers';

export default defineView({
  universalIdentifier: VIEW_IDS['pipeline-board'],
  name: 'Pipeline',
  objectUniversalIdentifier: OBJECT_IDS.campaignContact,
  type: ViewType.KANBAN,
  icon: 'IconLayoutKanban',
  position: 1,
  mainGroupByFieldMetadataUniversalIdentifier: FIELD_IDS.campaignContact.stage,
  fields: [
    { universalIdentifier: '41d4c3cd-f103-4055-88b8-e49e2ab47f60', fieldMetadataUniversalIdentifier: FIELD_IDS.campaignContact.name, position: 0, isVisible: true, size: 180 },
    { universalIdentifier: 'bea0725e-3817-4d79-aa3b-0176052dceed', fieldMetadataUniversalIdentifier: FIELD_IDS.campaignContact.person, position: 1, isVisible: true, size: 180 },
    { universalIdentifier: '362da718-1d3e-4b75-b658-14bd4d372a3c', fieldMetadataUniversalIdentifier: FIELD_IDS.campaignContact.company, position: 2, isVisible: true, size: 180 },
    { universalIdentifier: 'e79e438e-8683-45f8-a8f0-59e11c3e979b', fieldMetadataUniversalIdentifier: FIELD_IDS.campaignContact.jobOpening, position: 3, isVisible: true, size: 180 },
    { universalIdentifier: '24e0c0ec-5f03-4e5d-8eb5-49366b63e3ce', fieldMetadataUniversalIdentifier: FIELD_IDS.campaignContact.leadScore, position: 4, isVisible: true, size: 180 },
    { universalIdentifier: '38b0f106-399e-488e-ae25-7fbf70150f09', fieldMetadataUniversalIdentifier: FIELD_IDS.campaignContact.outcome, position: 5, isVisible: true, size: 180 },
  ],
  groups: [
    { universalIdentifier: '04edc81a-f04c-4156-82d5-f41ea47bef41', fieldValue: 'RESEARCHING', position: 0, isVisible: true },
    { universalIdentifier: 'b74ab701-f12f-424b-ab02-5fb7974a5f7c', fieldValue: 'READY_TO_DRAFT', position: 1, isVisible: true },
    { universalIdentifier: 'f0a9953b-1cd6-48f1-b3b3-727642210b66', fieldValue: 'DRAFTED', position: 2, isVisible: true },
    { universalIdentifier: 'd994df16-1ef3-4e89-bd1f-b10ffa6afe0a', fieldValue: 'AWAITING_APPROVAL', position: 3, isVisible: true },
    { universalIdentifier: '7ecad148-3cf9-44c8-919c-41449d7be0a9', fieldValue: 'APPROVED', position: 4, isVisible: true },
    { universalIdentifier: 'dcd1e307-b29d-4148-85be-454db8a7ede9', fieldValue: 'SENT', position: 5, isVisible: true },
    { universalIdentifier: 'adfa2c7d-6ec0-485b-8e84-b8e090228447', fieldValue: 'REPLIED', position: 6, isVisible: true },
    { universalIdentifier: '895ff8e8-0066-4524-b521-6bbce496807b', fieldValue: 'MEETING', position: 7, isVisible: true },
    { universalIdentifier: 'bfe384c7-20a1-4bfc-9149-b9429ab2e5ad', fieldValue: 'CLOSED', position: 8, isVisible: true },
    { universalIdentifier: '03cb08c9-3aaa-4ceb-98f1-5a7ef37dd63a', fieldValue: 'SUPPRESSED', position: 9, isVisible: true },
  ],
});
