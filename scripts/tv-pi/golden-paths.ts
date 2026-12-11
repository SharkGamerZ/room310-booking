// Writes tv-pi/tests/golden-paths.json: the furniture footprints (src/lib/room3d/keep-out.ts) and the route from
// the door to each seat (planVisit). tv-pi/tests/test_anim.py checks the shipped art's routes against it and that no
// route enters a footprint; tests/tv-pi-parity.test.ts checks the file is what the web code gives.
//
//   npx tsx scripts/tv-pi/golden-paths.ts
import { writeFileSync } from 'node:fs';
import { goldenPaths } from '../../tests/helpers/tv-pi-golden-paths';

writeFileSync('tv-pi/tests/golden-paths.json', `${JSON.stringify(goldenPaths())}\n`);
console.log('wrote tv-pi/tests/golden-paths.json');
