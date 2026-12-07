// Offline checks over every definition in the app. They do not replace installing it:
// the server applies rules that are not checked here.
/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

const modules = import.meta.glob(['../../**/*.{object,field,relation,role,view,logic-function}.ts', '../../logic-functions/*.ts'], {
  eager: true,
}) as Record<string, { default?: any }>;

const definitions = Object.entries(modules).flatMap(([path, module]) => (module.default?.config ? [{ path, ...module.default }] : []));

const identifiers = (value: unknown, found: string[] = []): string[] => {
  if (!value || typeof value !== 'object') return found;

  for (const [key, entry] of Object.entries(value)) {
    if (key === 'universalIdentifier' && typeof entry === 'string') found.push(entry);
    else identifiers(entry, found);
  }

  return found;
};

// The CRM refuses these as object or field names.
const RESERVED = ['job', 'jobs', 'type', 'types', 'link', 'links', 'event', 'events', 'field', 'fields', 'object', 'index', 'plan', 'user', 'role', 'search', 'address', 'relation'];

describe('app definitions', () => {
  it('all pass the SDK checks', () => {
    expect(definitions.length).toBeGreaterThan(60);
    expect(definitions.filter((definition) => definition.success !== true).map(({ path, errors }) => [path, errors])).toEqual([]);
  });

  it('never share a universal identifier', () => {
    // Role and view entries repeat object and field identifiers to point at them.
    const declared = definitions
      .filter(({ path }) => !path.endsWith('.role.ts'))
      .flatMap(({ config }) => identifiers(config));

    expect(declared.filter((id, at) => declared.indexOf(id) !== at)).toEqual([]);
    expect(declared.every((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))).toBe(true);
  });

  it('use no reserved names', () => {
    const names = definitions.flatMap(({ config }) => [
      config.nameSingular,
      config.namePlural,
      ...(config.fields ?? []).map((field: any) => field.name),
      config.type ? config.name : undefined,
    ]);

    expect(names.filter((name) => RESERVED.includes(name))).toEqual([]);
  });

  it('declare both ends of every relation', () => {
    const relations = new Map(
      definitions.filter(({ config }) => config.type === 'RELATION').map(({ config }) => [config.universalIdentifier, config]),
    );

    for (const relation of relations.values()) {
      const other = relations.get(relation.relationTargetFieldMetadataUniversalIdentifier);

      expect(other?.relationTargetFieldMetadataUniversalIdentifier, relation.name).toBe(relation.universalIdentifier);
      expect(other?.objectUniversalIdentifier, relation.name).toBe(relation.relationTargetObjectMetadataUniversalIdentifier);
    }
  });
});
