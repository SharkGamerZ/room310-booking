/**
 * Dump the 3D room spec to JSON for the Blender asset scripts.
 *
 * Run from the project root:
 *   npx tsx scripts/room3d/dump-spec.ts
 */

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { roomSpec } from '../../src/lib/room3d/spec';

const here = dirname(fileURLToPath(import.meta.url));
const output = join(here, 'spec.json');

writeFileSync(output, `${JSON.stringify(roomSpec(), null, 2)}\n`);
console.log(`wrote ${output}`);
