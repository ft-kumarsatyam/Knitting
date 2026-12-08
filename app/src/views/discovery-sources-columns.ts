import { FIELD_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.discoverySource;

// Column order of both Discovery sources views. One stable view-field identifier per column per view.
const COLUMNS = [
  [ID.name, 220],
  [ID.kind, 130],
  [ID.lastState, 130],
  [ID.lastRunAt, 160],
  [ID.lastMessage, 320],
  [ID.retryAfterAt, 160],
  [ID.lastFoundCount, 120],
  [ID.handle, 220],
  [ID.isEnabled, 80],
  [ID.company, 180],
] as const;

export const discoverySourcesColumns = (viewFieldIds: readonly string[]) =>
  COLUMNS.map(([fieldMetadataUniversalIdentifier, size], position) => ({
    universalIdentifier: viewFieldIds[position],
    fieldMetadataUniversalIdentifier,
    position,
    isVisible: true,
    size,
  }));
