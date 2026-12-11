// Writes tv-pi/tests/golden-life.json: the snow and tree-light numbers of src/lib/room3d/life.ts.
// tv-pi/tvpi/anim.py must give the same; tests/tv-pi-parity.test.ts and tv-pi/tests/test_anim.py compare.
//
//   npx tsx scripts/tv-pi/golden-life.ts
import { writeFileSync } from 'node:fs';
import { goldenLife } from '../../tests/helpers/tv-pi-golden-life';

writeFileSync('tv-pi/tests/golden-life.json', `${JSON.stringify(goldenLife())}\n`);
console.log('wrote tv-pi/tests/golden-life.json');
