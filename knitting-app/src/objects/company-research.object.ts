import { defineObject, FieldType } from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.companyResearch;

// One research run for one company (master plan 6.6 and 8.4). Fields are read-only on screen:
// the score changes only through "Override score", which records who changed it and why.
const text = (universalIdentifier: string, name: string, label: string, rows = 4) => ({
  universalIdentifier,
  name,
  type: FieldType.TEXT as const,
  label,
  isUIEditable: false,
  universalSettings: { displayedMaxRows: rows },
});

const points = (universalIdentifier: string, name: string, label: string) => ({
  universalIdentifier,
  name,
  type: FieldType.NUMBER as const,
  label,
  isUIEditable: false,
});

export default defineObject({
  universalIdentifier: OBJECT_IDS.companyResearch,
  nameSingular: 'companyResearch',
  namePlural: 'companyResearches',
  labelSingular: 'Research',
  labelPlural: 'Research',
  description: 'AI research and lead score for a company, from the evidence held at the time',
  icon: 'IconListSearch',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.name,
  fields: [
    { universalIdentifier: ID.name, name: 'name', type: FieldType.TEXT, label: 'Name' },
    text(ID.summary, 'summary', 'Summary', 8),
    {
      universalIdentifier: ID.recommendation,
      name: 'recommendation',
      type: FieldType.SELECT,
      label: 'Recommendation',
      isUIEditable: false,
      options: [
        { id: '195c75c1-2419-479c-94b8-12f8ac4d4a9c', value: 'APPLY', label: 'Apply', position: 0, color: 'green' },
        { id: 'ba675f94-f27e-4892-b388-5b7b7784527a', value: 'SPECULATIVE', label: 'Speculative outreach', position: 1, color: 'turquoise' },
        { id: '5d9b9d51-70da-48ac-af05-70254d765dce', value: 'SKIP', label: 'Skip', position: 2, color: 'gray' },
      ],
    },
    points(ID.score, 'score', 'Lead score (0-100)'),
    points(ID.roleScore, 'roleScore', 'Role relevance (of 30)'),
    points(ID.skillsScore, 'skillsScore', 'Skills match (of 25)'),
    points(ID.companyScore, 'companyScore', 'Company relevance (of 20)'),
    points(ID.hiringScore, 'hiringScore', 'Hiring signal (of 15)'),
    points(ID.contactScore, 'contactScore', 'Contact relevance (of 10)'),
    text(ID.explanation, 'explanation', 'Explanation', 10),
    text(ID.hiringSignals, 'hiringSignals', 'Hiring signals found'),
    text(ID.technologySignals, 'technologySignals', 'Technology signals found'),
    text(ID.unknowns, 'unknowns', 'Unknown'),
    text(ID.evidence, 'evidence', 'Evidence', 10),
    text(ID.factsUsed, 'factsUsed', 'Facts used', 10),
    text(ID.contactName, 'contactName', 'Contact considered', 1),
    text(ID.pastedNote, 'pastedNote', 'Text you added'),
    text(ID.pastedLink, 'pastedLink', 'Link for that text', 1),
    text(ID.inputHash, 'inputHash', 'Input fingerprint', 1),
    text(ID.model, 'model', 'Model', 1),
    text(ID.promptVersion, 'promptVersion', 'Prompt version', 1),
    { universalIdentifier: ID.researchedAt, name: 'researchedAt', type: FieldType.DATE_TIME, label: 'Researched', isUIEditable: false },
    points(ID.overrideScore, 'overrideScore', 'Your score'),
    text(ID.overrideReason, 'overrideReason', 'Why you changed it'),
    { universalIdentifier: ID.overriddenAt, name: 'overriddenAt', type: FieldType.DATE_TIME, label: 'Changed', isUIEditable: false },
    text(ID.overrideHistory, 'overrideHistory', 'Score changes', 10),
    text('0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c20', 'interviewBriefing', 'Interview briefing', 20),
    { universalIdentifier: '0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c21', name: 'briefedAt', type: FieldType.DATE_TIME, label: 'Briefing made', isUIEditable: false },
  ],
});
