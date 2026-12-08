import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The CRM refuses to install an app whose field or option labels contain a comma.
describe('metadata labels', () => {
  for (const folder of ['objects', 'fields']) {
    const directory = join(__dirname, '..', folder);

    for (const file of readdirSync(directory).filter((name) => name.endsWith('.ts'))) {
      it(`${folder}/${file} has no comma in a label`, () => {
        const source = readFileSync(join(directory, file), 'utf8');
        const labels = [...source.matchAll(/\blabel(?:Singular|Plural)?:\s*(['"])((?:(?!\1).)*)\1/g)].map((match) => match[2]);

        expect(labels.filter((label) => label.includes(','))).toEqual([]);
      });
    }
  }
});
