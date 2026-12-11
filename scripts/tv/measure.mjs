// Frame-rate probe of the office display in headless Thorium (SwiftShader: only the
// frame COUNT is meaningful, not the GPU time). Counts requestAnimationFrame callbacks
// (the room's loop asks for one frame per drawn frame) while the room idles and while
// a visitor walks, and reads the JS heap before and after.
//
//   TV_BASE=http://127.0.0.1:8791 node scripts/tv/measure.mjs
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { delay, pairDisplay, startChrome } from './cdp.mjs';

const CHROME = process.env.CHROME_BIN ?? '/opt/thorium-browser-avx2/thorium';
const BASE = process.env.TV_BASE ?? 'http://127.0.0.1:8791';
const ADMIN_CODE = process.env.ADMIN_CODE ?? 'admin310';
const PORT = Number(process.env.CDP_PORT ?? 9362);
const PROFILE = path.join(os.tmpdir(), `tv-measure-profile-${Date.now()}`);

const HOOK = `(() => {
  window.__raf = 0;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((t) => { window.__raf += 1; cb(t); });
})();`;

async function main() {
  const token = await pairDisplay(BASE, ADMIN_CODE);
  const { cdp, close } = await startChrome({ chrome: CHROME, port: PORT, profile: PROFILE });
  try {
    const { browserContextId } = await cdp.send('Target.createBrowserContext');
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const run = (expression) =>
      cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId).then((r) => r.result.value);
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Network.enable', {}, sessionId);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false }, sessionId);
    await cdp.send('Network.setCookie', { name: 'room310_display', value: token, domain: '127.0.0.1', path: '/', httpOnly: true }, sessionId);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: HOOK }, sessionId);
    const query = process.env.TV_QUERY ?? 'at=2026-12-10T11:00&visit=desensi:8';
    await cdp.send('Page.navigate', { url: `${BASE}/tv?${query}` }, sessionId);
    for (let i = 0; i < 150; i += 1) {
      if (await run("!!document.querySelector('canvas') && !document.querySelector('.room-loading')")) break;
      await delay(200);
    }
    const heap = async () => (await cdp.send('Runtime.getHeapUsage', {}, sessionId)).usedSize / 1048576;

    // The forced visit starts 1.5 s after the room is up and lasts about 25 s; the first window is the walk.
    await delay(800);
    let before = await run('window.__raf');
    await delay(10000);
    let after = await run('window.__raf');
    console.log(`first 10 s (arrival, walk, stand): ${((after - before) / 10).toFixed(1)} rAF/s`);

    await delay(30000);
    before = await run('window.__raf');
    await delay(10000);
    after = await run('window.__raf');
    console.log(`idle 10 s (people breathing, nobody walks): ${((after - before) / 10).toFixed(1)} rAF/s`);
    console.log(`JS heap ${(await heap()).toFixed(1)} MB`);
  } finally {
    await close();
    await rm(PROFILE, { recursive: true, force: true });
  }
}

await main();
