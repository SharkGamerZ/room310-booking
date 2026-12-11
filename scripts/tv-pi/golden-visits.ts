// Writes tv-pi/tests/golden-visits.json: the visits src/tv/easter-eggs.ts gives for a set of dates.
// The Python client (tv-pi/tvpi/eggs.py) must give the same numbers; tests/tv-pi-parity.test.ts
// and tv-pi/tests/test_eggs.py both compare against this file.
//
//   npx tsx scripts/tv-pi/golden-visits.ts
import { writeFileSync } from 'node:fs';
import { GOLDEN_DATES, goldenVisits } from '../../tests/helpers/tv-pi-golden';

writeFileSync('tv-pi/tests/golden-visits.json', `${JSON.stringify({ dates: GOLDEN_DATES, visits: goldenVisits() }, null, 1)}\n`);
console.log('wrote tv-pi/tests/golden-visits.json');
