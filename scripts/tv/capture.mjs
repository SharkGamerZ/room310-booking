// Screenshots of the office display (/tv) with headless Thorium (SwiftShader GL).
//
//   npm run build                       (wrangler dev serves dist/)
//   npx wrangler d1 migrations apply room310 --local
//   npx wrangler d1 execute room310 --local --file=scripts/tv/seed.sql
//   npx wrangler dev --port 8791 --ip 127.0.0.1 &
//   TV_BASE=http://127.0.0.1:8791 node scripts/tv/capture.mjs [name-filter]
//
// Pairs a display with the dev admin code, then shoots every scene at 1024x768 and
// 1280x1024 into design-shots/tv/. The clock is pinned with ?at=... (Rome wall time)
// and a visitor is started with ?visit=desensi:6 (see src/tv/TvRoom.svelte).
import { mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { delay, pairDisplay, startChrome } from './cdp.mjs';

const CHROME = process.env.CHROME_BIN ?? '/opt/thorium-browser-avx2/thorium';
const BASE = process.env.TV_BASE ?? 'http://127.0.0.1:8791';
const ADMIN_CODE = process.env.ADMIN_CODE ?? 'admin310';
const OUT = path.resolve(process.env.TV_OUT ?? 'design-shots/tv');
const PORT = Number(process.env.CDP_PORT ?? 9361);
const PROFILE = `${process.env.TV_PROFILE ?? os.tmpdir()}/tv-capture-profile-${Date.now()}`;
const FILTER = process.argv[2] ?? '';

const SIZES = { a: [1024, 768], b: [1280, 1024] };

/** [file stem, query, wait after the room is up (ms), sizes, paired?] */
const SHOTS = [
  ['day-1100', 'at=2026-12-10T11:00', 2500, 'ab', true],
  ['day-1530', 'at=2026-12-10T15:30', 2500, 'a', true],
  ['day-1830', 'at=2026-12-10T18:30', 2500, 'a', true],
  ['visit-walk-in', 'at=2026-12-10T11:00&visit=desensi:6', 3300, 'ab', true],
  ['visit-seq-1', 'at=2026-12-10T11:00&visit=desensi:8', 2150, 'a', true],
  ['visit-seq-2', 'at=2026-12-10T11:00&visit=desensi:8', 3200, 'a', true],
  ['visit-seq-3', 'at=2026-12-10T11:00&visit=desensi:8', 4500, 'a', true],
  ['visit-standing', 'at=2026-12-10T11:00&visit=pontarelli:3', 9500, 'a', true],
  ['visit-chat', 'at=2026-12-10T11:00&visit=desensi', 7500, 'a', true],
  ['night-evening', 'at=2026-12-10T21:30', 800, 'ab', true],
  ['night-weekend', 'at=2026-12-12T12:00', 800, 'a', true],
  ['night-before-opening', 'at=2026-12-10T05:45', 800, 'a', true],
  ['fallback-plan', 'at=2026-12-10T11:00&fallback=1', 1500, 'a', true],
  ['pair', '', 800, 'a', false]
];

async function main() {
  await mkdir(OUT, { recursive: true });
  const token = await pairDisplay(BASE, ADMIN_CODE);

  const { cdp, close } = await startChrome({ chrome: CHROME, port: PORT, profile: PROFILE });
  const problems = [];
  try {
    for (const [stem, query, wait, sizeKeys, paired] of SHOTS) {
      if (FILTER && !stem.includes(FILTER)) continue;
      for (const key of sizeKeys) {
        const [width, height] = SIZES[key];
        const { browserContextId } = await cdp.send('Target.createBrowserContext');
        const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
        const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
        await cdp.send('Page.enable', {}, sessionId);
        await cdp.send('Runtime.enable', {}, sessionId);
        await cdp.send('Network.enable', {}, sessionId);
        await cdp.send('Network.setCacheDisabled', { cacheDisabled: true }, sessionId);
        await cdp.send(
          'Emulation.setDeviceMetricsOverride',
          { width, height, deviceScaleFactor: 1, mobile: false },
          sessionId
        );
        if (paired) {
          await cdp.send(
            'Network.setCookie',
            { name: 'room310_display', value: token, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' },
            sessionId
          );
        }
        const logs = [];
        cdp.on((message) => {
          if (message.sessionId !== sessionId) return;
          if (message.method === 'Runtime.exceptionThrown') {
            logs.push(`EXCEPTION ${JSON.stringify(message.params.exceptionDetails).slice(0, 400)}`);
          }
          if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
            logs.push(`CONSOLE ${JSON.stringify(message.params.args).slice(0, 400)}`);
          }
        });

        await cdp.send('Page.navigate', { url: `${BASE}/tv${query ? `?${query}` : ''}` }, sessionId);
        // Wait until the room has loaded (or the screen needs no room).
        const started = Date.now();
        for (;;) {
          const state = await cdp.send(
            'Runtime.evaluate',
            {
              expression: `JSON.stringify({
                day: !!document.querySelector('.tv-day'),
                loading: !!document.querySelector('.room-loading'),
                canvas: !!document.querySelector('canvas'),
                night: !!document.querySelector('.night'),
                pair: !!document.querySelector('.pair'),
                plan: !!document.querySelector('.plan svg')
              })`,
              returnByValue: true
            },
            sessionId
          );
          const s = JSON.parse(state.result.value);
          if (s.night || s.pair || s.plan || (s.day && s.canvas && !s.loading)) break;
          if (Date.now() - started > 40000) {
            logs.push('TIMEOUT waiting for the room');
            break;
          }
          await delay(200);
        }
        await delay(wait);
        const { data } = await cdp.send(
          'Page.captureScreenshot',
          { format: 'png', fromSurface: true, captureBeyondViewport: false },
          sessionId
        );
        const file = path.join(OUT, `${stem}-${width}x${height}.png`);
        await writeFile(file, Buffer.from(data, 'base64'));
        console.log('wrote', file, logs.length ? `(${logs.length} problems)` : '');
        for (const line of logs) {
          console.log('  ', line);
          problems.push(`${stem}-${width}: ${line}`);
        }
        await cdp.send('Target.closeTarget', { targetId });
        await cdp.send('Target.disposeBrowserContext', { browserContextId });
      }
    }
  } finally {
    await close();
    await rm(PROFILE, { recursive: true, force: true });
  }
  if (problems.length > 0) {
    console.error(`${problems.length} problems`);
    process.exitCode = 1;
  }
}

await main();
