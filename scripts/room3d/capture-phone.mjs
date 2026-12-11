// Phone screenshots of the app with the 3D room (round 2026-12-11, W7), against a local
// `wrangler dev` that serves dist (see scripts/room3d/perf/run-all.sh for the setup).
//
//   ROOM_BASE=http://127.0.0.1:8844 node scripts/room3d/capture-phone.mjs <outDir>
//
// Per size (390x844, 375x667) and scheme (light, dark): the 3D room in its 4 views, the seat sheet
// opened by a real touch on a seat in the 3D room, the Plan toggle, the Stats sheet header and the
// admin page. Touch input goes through Input.dispatchTouchEvent, so the canvas gestures are the
// real ones. Headless Thorium, SwiftShader GL (GPU time is meaningless, layout and logic are real).
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_BIN ?? '/opt/thorium-browser-avx2/thorium';
const BASE = process.env.ROOM_BASE ?? 'http://127.0.0.1:8844';
const PORT = Number(process.env.CDP_PORT ?? 9355);
const OUT = path.resolve(process.argv[2] ?? 'design-shots/round-1211/W7');
const DAY = process.env.SHOT_DAY ?? '2026-12-10';
const HOUR = Number(process.env.SHOT_HOUR ?? 11);
const SIZES = process.env.ONLY ? [process.env.ONLY.split('x').map(Number)] : [
  [390, 844],
  [375, 667]
];
const SCHEMES = process.env.SCHEME ? [process.env.SCHEME] : ['light', 'dark'];
const USER_DIR = path.join(os.tmpdir(), `w7-profile-${Date.now()}`);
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
      if (message.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(message.params.type)) {
        console.error('PAGE', message.params.type, JSON.stringify(message.params.args).slice(0, 300));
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
    body: JSON.stringify({ code: 'room310', name, confirm: true })
  });
  if (!response.ok) throw new Error(`join failed: ${response.status}`);
  const pair = (response.headers.getSetCookie?.()[0] ?? '').split(';')[0];
  const index = pair.indexOf('=');
  return { name: pair.slice(0, index), value: pair.slice(index + 1) };
}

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
    const cookie = await joinCookie('Phone Shot Viewer');
    const report = [];

    for (const [width, height] of SIZES) {
      for (const scheme of SCHEMES) {
        const tag = `${width}x${height}-${scheme}`;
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
        const tap = async (x, y) => {
          await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
          await delay(40);
          await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          await delay(120);
        };

        for (const domain of ['Page', 'Runtime', 'Network']) await call(`${domain}.enable`);
        await call('Network.setCookie', { ...cookie, domain: '127.0.0.1', path: '/', sameSite: 'Lax' });
        await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
        await call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });

        // Fresh storage: the default is the 3D room.
        await call('Page.navigate', { url: `${BASE}/` });
        await waitFor("document.readyState === 'complete'");
        await evaluate('localStorage.clear(); true');
        await call('Page.navigate', { url: `${BASE}/?d=${DAY}&h=${HOUR}` });
        await waitFor("document.querySelector('.view-toggle.phone')");
        await waitFor("document.querySelector('.room-slot.ready')", 90000);
        await delay(1800);

        const info = {
          tag,
          rooted: await evaluate("document.querySelector('.stage')?.classList.contains('room-on')"),
          canvas: await evaluate(`(() => { const r = document.querySelector('.room-canvas')?.getBoundingClientRect(); return r ? [Math.round(r.width), Math.round(r.height)] : null; })()`),
          hScroll: await evaluate('document.documentElement.scrollWidth - innerWidth'),
          toggle: await evaluate(`(() => [...document.querySelectorAll('.view-toggle.phone button, .room-view-dot, .room-turn')].map((b) => { const r = b.getBoundingClientRect(); return [b.getAttribute('aria-label') || b.textContent.trim(), Math.round(r.width), Math.round(r.height), Math.round(r.left), Math.round(r.top)]; }))()`)
        };

        console.error('step', tag, '// The four views');
        // The four views, through the view buttons (the same path a thumb takes).
        for (let k = 0; k < 4; k += 1) {
          await evaluate(`document.querySelectorAll('.room-view-dot')[${k}].click(); true`);
          await delay(1500);
          await shot(`room-v${k}`);
        }
        await evaluate("document.querySelectorAll('.room-view-dot')[0].click(); true");
        await delay(1500);

        console.error('step', tag, '// Seat sheet: find');
        // Seat sheet: find a seat by tapping a grid of points on the canvas (view 1), then close it with a
        // tap on empty floor (the sheet must not fight the canvas).
        const canvasBox = await evaluate(`(() => { const r = document.querySelector('.room-canvas').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
        let seatPoint = null;
        // A tap costs about two seconds on software GL, so try a few spots around a seat of the
        // default view instead of scanning the canvas.
        const candidates = [[0.66, 0.585], [0.66, 0.55], [0.62, 0.6], [0.7, 0.56], [0.58, 0.5], [0.5, 0.5], [0.4, 0.45], [0.7, 0.48], [0.62, 0.65]];
        for (const [fx, fy] of candidates) {
          const x = Math.round(canvasBox.x + canvasBox.w * fx);
          const y = Math.round(canvasBox.y + canvasBox.h * fy);
          await tap(x, y);
          if (await evaluate("document.querySelector('.seat-sheet.open') !== null")) {
            seatPoint = { x, y };
            break;
          }
        }
        info.seatTap = seatPoint;
        if (seatPoint) {
          await delay(700);
          info.sheetOpenCanvas = await evaluate(`(() => { const r = document.querySelector('.room-canvas').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })()`);
          await shot('seat-sheet-3d');
          // A tap on empty floor (top of the stage, above the room) closes the sheet.
          await tap(Math.round(canvasBox.x + 14), Math.round(canvasBox.y + 14));
          await delay(500);
          info.closedByEmptyTap = await evaluate("document.querySelector('.seat-sheet.open') === null");
        }

        console.error('step', tag, '// Plan toggle');
        // Plan toggle (and back: the choice is remembered).
        await evaluate("[...document.querySelectorAll('.view-toggle.phone button')][1].click(); true");
        await delay(900);
        await shot('plan-toggle');
        info.storedAfterPlan = await evaluate("localStorage.getItem('room310.phoneView')");
        await evaluate("[...document.querySelectorAll('.view-toggle.phone button')][0].click(); true");
        await waitFor("document.querySelector('.room-slot.ready')", 90000);
        await delay(1200);
        info.storedAfterRoom = await evaluate("localStorage.getItem('room310.phoneView')");

        console.error('step', tag, '// Stats sheet heade');
        // Hour strip with a real touch: 16:00 (the room's light and the people change).
        console.error('step', tag, 'hour');
        const strip = await evaluate(`(() => { const r = document.querySelector('[role=slider][aria-label^="Hour on"]').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
        info.hourBefore = await evaluate(`document.querySelector('[role=slider][aria-label^="Hour on"]').getAttribute('aria-valuenow')`);
        await tap(Math.round(strip.x + strip.w * (9.5 / 12)), Math.round(strip.y + strip.h / 2));
        await delay(1800);
        info.hourAfter = await evaluate(`document.querySelector('[role=slider][aria-label^="Hour on"]').getAttribute('aria-valuenow')`);
        await shot('room-hour');

        // Stats sheet header.
        await evaluate("document.querySelector('.dock .wkbtn')?.click(); true");
        await delay(600);
        const statsOpen = await evaluate(`(() => { const t = [...document.querySelectorAll('.week-sheet [role=tab]')].find((b) => b.textContent.trim() === 'Stats'); t?.click(); return Boolean(t); })()`);
        info.statsTab = statsOpen;
        await delay(1200);
        info.statsTitle = await evaluate("document.querySelector('#ws-t')?.textContent");
        await shot('stats-header');

        // Admin page at phone width: the top line (separator contrast) and a person row (colour select).
        console.error('step', tag, 'admin');
        const adminResponse = await fetch(`${BASE}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: process.env.ADMIN_CODE ?? 'admin310' })
        });
        const adminPair = (adminResponse.headers.getSetCookie?.()[0] ?? '').split(';')[0];
        if (adminResponse.ok && adminPair) {
          await call('Network.setCookie', {
            name: adminPair.slice(0, adminPair.indexOf('=')),
            value: adminPair.slice(adminPair.indexOf('=') + 1),
            domain: '127.0.0.1', path: '/', sameSite: 'Lax'
          });
          await call('Page.navigate', { url: `${BASE}/admin` });
          await waitFor("document.querySelector('.person-row')", 60000);
          await delay(600);
          info.admin = await evaluate(`(() => {
            const nctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
            const rgba = (c) => { nctx.clearRect(0, 0, 1, 1); nctx.fillStyle = '#000'; nctx.fillStyle = c; nctx.fillRect(0, 0, 1, 1); return [...nctx.getImageData(0, 0, 1, 1).data]; };
            const rgb = (c) => rgba(c).slice(0, 3);
            const lin = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
            const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
            const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
            const bgOf = (el) => { for (let n = el; n; n = n.parentElement) { const v = rgba(getComputedStyle(n).backgroundColor); if (v[3] === 255) return v.slice(0, 3); } return [255, 255, 255]; };
            const sep = document.querySelector('.admin-window-sep');
            const select = document.querySelector('.person-colour select');
            const style = getComputedStyle(select);
            const context = document.createElement('canvas').getContext('2d');
            context.font = style.font;
            const text = select.options[select.selectedIndex].text;
            const textW = context.measureText(text).width;
            const usable = select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 22;
            return {
              separatorContrast: Number(ratio(rgb(getComputedStyle(sep).color), bgOf(sep)).toFixed(2)),
              colourSelectText: text,
              colourSelectTextWidth: Math.round(textW),
              colourSelectUsableWidth: Math.round(usable),
              colourSelectClipped: textW > usable,
              hScroll: document.documentElement.scrollWidth - innerWidth
            };
          })()`);
          await evaluate('window.scrollTo(0, 0); true');
          await shot('admin-top');
          await evaluate("document.querySelector('.person-row').scrollIntoView({ block: 'center' }); true");
          await delay(400);
          await shot('admin-row');
        }

        report.push(info);
        await cdp.send('Target.disposeBrowserContext', { browserContextId });
      }
    }
    await writeFile(path.join(OUT, 'capture-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    chrome.kill();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
