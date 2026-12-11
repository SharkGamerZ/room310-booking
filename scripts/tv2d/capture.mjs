// Screenshots of the light office display (/tv2d) with headless Thorium (software rendering).
//
//   npm run build
//   npx wrangler d1 migrations apply room310 --local
//   npx wrangler d1 execute room310 --local --file=scripts/tv/seed.sql
//   npx wrangler dev --port 8791 --ip 127.0.0.1 &
//   TV_BASE=http://127.0.0.1:8791 node scripts/tv2d/capture.mjs [name-filter]
//
// Pairs a display with the dev admin code, then shoots the day, the night and an arrival at 1280x1024
// into design-shots/tv2d/. The clock is pinned with ?at=... (Rome wall time).
import { mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { delay, pairDisplay, startChrome } from '../tv/cdp.mjs';

const CHROME = process.env.CHROME_BIN ?? '/opt/thorium-browser-avx2/thorium';
const BASE = process.env.TV_BASE ?? 'http://127.0.0.1:8791';
const ADMIN_CODE = process.env.ADMIN_CODE ?? 'admin310';
const OUT = path.resolve(process.env.TV2D_OUT ?? 'design-shots/tv2d');
const PORT = Number(process.env.CDP_PORT ?? 9362);
const PROFILE = `${process.env.TV2D_PROFILE ?? os.tmpdir()}/tv2d-capture-profile-${Date.now()}`;
const FILTER = process.argv[2] ?? '';

/** [file stem, query, wait after the display is up (ms), width, height] */
const SHOTS = [
  ['day-1120', 'at=2026-12-11T11:20', 1500, 1280, 1024],
  ['night-2200', 'at=2026-12-11T22:00', 1000, 1280, 1024],
  ['arrive-1000', 'at=2026-12-11T09:59:55', 7000, 1280, 1024],
  ['day-1120', 'at=2026-12-11T11:20', 1500, 1024, 768]
];

async function main() {
  await mkdir(OUT, { recursive: true });
  const token = await pairDisplay(BASE, ADMIN_CODE);
  const { cdp, close } = await startChrome({ chrome: CHROME, port: PORT, profile: PROFILE });
  const problems = [];
  try {
    for (const [stem, query, wait, width, height] of SHOTS) {
      if (FILTER && !stem.includes(FILTER)) continue;
      const { browserContextId } = await cdp.send('Target.createBrowserContext');
      const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
      const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
      await cdp.send('Page.enable', {}, sessionId);
      await cdp.send('Runtime.enable', {}, sessionId);
      await cdp.send('Network.enable', {}, sessionId);
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true }, sessionId);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
      await cdp.send(
        'Network.setCookie',
        { name: 'room310_display', value: token, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' },
        sessionId
      );
      const logs = [];
      cdp.on((message) => {
        if (message.sessionId !== sessionId) return;
        if (message.method === 'Runtime.exceptionThrown') {
          logs.push(`EXCEPTION ${JSON.stringify(message.params.exceptionDetails).slice(0, 500)}`);
        }
        if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
          logs.push(`CONSOLE ${JSON.stringify(message.params.args).slice(0, 500)}`);
        }
      });
      await cdp.send('Page.navigate', { url: `${BASE}/tv2d${query ? `?${query}` : ''}` }, sessionId);
      const started = Date.now();
      for (;;) {
        const state = await cdp.send(
          'Runtime.evaluate',
          {
            expression: `JSON.stringify({
              run: !document.querySelector('.tv2d-layer.boot') && !document.querySelector('.pair'),
              canvas: (() => { const c = document.querySelector('canvas'); return !!c && c.width > 1 && c.height > 1; })(),
              pair: !!document.querySelector('.pair')
            })`,
            returnByValue: true
          },
          sessionId
        );
        const s = JSON.parse(state.result.value);
        if (s.pair) {
          logs.push('PAIR SCREEN instead of the room');
          break;
        }
        if (s.run && s.canvas) break;
        if (Date.now() - started > 45000) {
          logs.push('TIMEOUT waiting for the display');
          break;
        }
        await delay(200);
      }
      await delay(wait);
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false }, sessionId);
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
