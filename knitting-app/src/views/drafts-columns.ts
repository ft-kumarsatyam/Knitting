import { FIELD_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.outreachMessage;

// Column order of every Drafts view (DESIGN_SPEC 2.5). One stable view-field identifier per column per view.
const COLUMNS = [
  [ID.subject, 280],
  [ID.contactMethod, 220],
  [ID.pipelineEntry, 180],
  [ID.senderStatus, 180],
  [ID.draftVersion, 100],
  [ID.sentAt, 160],
] as const;

export const draftsColumns = (viewFieldIds: readonly [string, string, string, string, string, string]) =>
  COLUMNS.map(([fieldMetadataUniversalIdentifier, size], position) => ({
    universalIdentifier: viewFieldIds[position],
    fieldMetadataUniversalIdentifier,
    position,
    isVisible: true,
    size,
  }));
