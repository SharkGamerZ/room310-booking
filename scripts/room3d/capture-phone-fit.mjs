// Phone framing and touch-target check (round 1211b, W10), against a local `wrangler dev` that serves dist.
//
//   ROOM_BASE=http://127.0.0.1:8844 node scripts/room3d/capture-phone-fit.mjs <outDir>
//
// Per size (default 375x667, 390x844, 375x550) and scheme (default light): the 3D room in its 4 views
// (screenshots), how far the room's own pixels reach inside the canvas (so clipping shows as a number,
// not only in a picture) and every visible button, link or slider smaller than 44 px. Run wrangler dev
// and this script in one ds-sandbox shell (separate sandbox shells cannot reach each other's ports).
// Headless Thorium, SwiftShader GL: layout and logic are real, GPU time is meaningless.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_BIN ?? '/opt/thorium-browser-avx2/thorium';
const BASE = process.env.ROOM_BASE ?? 'http://127.0.0.1:8844';
const PORT = Number(process.env.CDP_PORT ?? 9366);
const OUT = path.resolve(process.argv[2] ?? 'design-shots/round-1211b/W10');
const TAG = process.env.TAG ?? 'fit';
const DAY = process.env.SHOT_DAY ?? '2026-12-10';
const HOUR = Number(process.env.SHOT_HOUR ?? 11);
const SIZES = (process.env.SIZES ?? '375x667,390x844,375x550').split(',').map((size) => size.split('x').map(Number));
const SCHEMES = (process.env.SCHEMES ?? 'light').split(',');
const USER_DIR = path.join(os.tmpdir(), `w10-profile-${Date.now()}`);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') {
        console.error('PAGE EXCEPTION', JSON.stringify(message.params.exceptionDetails).slice(0, 600));
      }
      if (message.id && this.pending.has(message.id)) {
        const request = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) request.reject(new Error(JSON.stringify(message.error)));
        else request.resolve(message.result);
      }
    });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    const message = { id, method, params };
    if (sessionId) message.sessionId = sessionId;
    this.ws.send(JSON.stringify(message));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

async function joinCookie(name) {
  const response = await fetch(`${BASE}/api/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: process.env.OFFICE_CODE ?? 'room310', name, confirm: true })
  });
  if (!response.ok) throw new Error(`join failed: ${response.status}`);
  const pair = (response.headers.getSetCookie?.()[0] ?? '').split(';')[0];
  const index = pair.indexOf('=');
  return { name: pair.slice(0, index), value: pair.slice(index + 1) };
}

// Runs in the page: elements a thumb can hit that are smaller than 44 px in either direction.
const SMALL_TARGETS = `(() => {
  const out = [];
  const sel = 'button, a[href], [role=button], [role=slider], [role=tab], [role=menuitem], input, select, summary';
  for (const el of document.querySelectorAll(sel)) {
    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    if (r.width === 0 || r.height === 0 || style.visibility === 'hidden' || style.display === 'none') continue;
    if (el.closest('[aria-hidden=true], .visually-hidden') || el.classList.contains('visually-hidden')) continue;
    if (r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) continue;
    if (r.width < 43.5 || r.height < 43.5) {
      out.push({
        tag: el.tagName.toLowerCase(),
        cls: String(el.className?.baseVal ?? el.className).slice(0, 40),
        label: (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 40),
        w: Math.round(r.width * 10) / 10,
        h: Math.round(r.height * 10) / 10,
        x: Math.round(r.left),
        y: Math.round(r.top)
      });
    }
  }
  return out;
})()`;

async function main() {
  await mkdir(OUT, { recursive: true });
  await mkdir(USER_DIR, { recursive: true });
  const chrome = spawn(
    CHROME,
    [
      '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--password-store=basic',
      '--use-mock-keychain', '--enable-unsafe-swiftshader', '--disable-background-networking',
      `--remote-debugging-port=${PORT}`, `--user-data-dir=${USER_DIR}`, 'about:blank'
    ],
    { stdio: ['ignore', 'ignore', 'ignore'] }
  );
  try {
    let version;
    for (let i = 0; i < 100; i += 1) {
      try {
        version = await fetch(`http://127.0.0.1:${PORT}/json/version`).then((r) => r.json());
        break;
      } catch {
        await delay(100);
      }
    }
    if (!version) throw new Error('chrome did not start');
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    const cdp = new CDP(ws);
    const cookie = await joinCookie('Fit Shot Viewer');
    const report = [];

    for (const [width, height] of SIZES) {
      for (const scheme of SCHEMES) {
        const tag = `${TAG}-${width}x${height}-${scheme}`;
        const { browserContextId } = await cdp.send('Target.createBrowserContext');
        const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
        const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
        const call = (method, params) => cdp.send(method, params, sessionId);
        const evaluate = async (expression) => {
          const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
          if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 400));
          return result.result?.value;
        };
        const waitFor = async (expression, timeout = 60000) => {
          const started = Date.now();
          while (Date.now() - started < timeout) {
            if (await evaluate(`Boolean(${expression})`)) return;
            await delay(80);
          }
          throw new Error(`timeout waiting for ${expression}`);
        };
        const shot = async (name) => {
          const { data } = await call('Page.captureScreenshot', { format: 'png' });
          await writeFile(path.join(OUT, `${tag}-${name}.png`), Buffer.from(data, 'base64'));
        };

        for (const domain of ['Page', 'Runtime', 'Network']) await call(`${domain}.enable`);
        await call('Network.setCookie', { ...cookie, domain: '127.0.0.1', path: '/', sameSite: 'Lax' });
        await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
        await call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });

        await call('Page.navigate', { url: `${BASE}/` });
        await waitFor("document.readyState === 'complete'");
        await evaluate('localStorage.clear(); true');
        await call('Page.navigate', { url: `${BASE}/?d=${DAY}&h=${HOUR}` });
        await waitFor("document.querySelector('.view-toggle.phone')");
        await waitFor("document.querySelector('.room-slot.ready')", 90000);
        await delay(1800);

        const info = {
          tag,
          canvas: await evaluate(`(() => { const r = document.querySelector('.room-canvas')?.getBoundingClientRect(); return r ? [Math.round(r.width), Math.round(r.height)] : null; })()`),
          smallTargets: await evaluate(SMALL_TARGETS)
        };

        for (let k = 0; k < 4; k += 1) {
          await evaluate(`document.querySelectorAll('.room-view-dot')[${k}].click(); true`);
          await delay(1500);
          await shot(`room-v${k}`);
        }

        // Plan view: the hit areas of the header, the dock and the map controls.
        await evaluate("[...document.querySelectorAll('.view-toggle.phone button')][1].click(); true");
        await delay(900);
        info.smallTargetsPlan = await evaluate(SMALL_TARGETS);
        await shot('plan');

        report.push(info);
        await cdp.send('Target.disposeBrowserContext', { browserContextId });
      }
    }
    await writeFile(path.join(OUT, `${TAG}-report.json`), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    chrome.kill();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
