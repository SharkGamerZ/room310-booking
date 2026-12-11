// Frame rate of the 3D room on a phone-class profile (round 2026-12-11, W7).
//
//   ROOM_BASE=http://127.0.0.1:8844 CPU=4 node scripts/room3d/phone-fps.mjs [outJson]
//
// Headless Thorium with mobile emulation (390x844 @2x, touch), CPU throttled (default 4x, a mid
// phone), against a local `wrangler dev` serving dist. It counts the frames the room draws (a frame
// = one requestAnimationFrame callback that issued draw calls) while idle, while a quarter turn
// animates, while a finger drags the room and while a two-finger pinch zooms it.
// GPU time is software (SwiftShader) and meaningless: the numbers say what the main thread costs
// (JS, scene update, draw-call submission), which is what a mid phone with a real GPU is limited by.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_BIN ?? '/opt/thorium-browser-avx2/thorium';
const BASE = process.env.ROOM_BASE ?? 'http://127.0.0.1:8844';
const PORT = Number(process.env.CDP_PORT ?? 9365);
const CPU = Number(process.env.CPU ?? 4);
const DAY = process.env.SHOT_DAY ?? '2026-12-15';
const HOUR = Number(process.env.SHOT_HOUR ?? 11);
const SIZE = (process.env.SIZE ?? '390x844').split('x').map(Number);
const OUT_JSON = process.argv[2];
const USER_DIR = path.join(os.tmpdir(), `w7-fps-profile-${Date.now()}`);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const HOOK = `(() => {
  const P = (window.__fps = { frames: [], draws: 0 });
  const proto = WebGL2RenderingContext.prototype;
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) {
    const original = proto[name];
    proto[name] = function (...args) { P.draws += 1; return original.apply(this, args); };
  }
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((ts) => {
    const d0 = P.draws, s = performance.now();
    cb(ts);
    if (P.draws > d0) P.frames.push({ at: s, ms: performance.now() - s });
  });
})();`;

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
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

const pct = (values, p) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
};
const round = (n, d = 1) => (n === null || n === undefined ? null : Number(n.toFixed(d)));

async function main() {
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
    const join = await fetch(`${BASE}/api/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'room310', name: 'Phone Shot Viewer', confirm: true })
    });
    const pair = (join.headers.getSetCookie?.()[0] ?? '').split(';')[0];
    const cookie = { name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1) };

    const { browserContextId } = await cdp.send('Target.createBrowserContext');
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const call = (method, params) => cdp.send(method, params, sessionId);
    const evaluate = async (expression) => {
      const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 400));
      return result.result?.value;
    };
    const waitFor = async (expression, timeout = 120000) => {
      const started = Date.now();
      while (Date.now() - started < timeout) {
        if (await evaluate(`Boolean(${expression})`)) return;
        await delay(100);
      }
      throw new Error(`timeout waiting for ${expression}`);
    };
    for (const domain of ['Page', 'Runtime', 'Network']) await call(`${domain}.enable`);
    await call('Network.setCookie', { ...cookie, domain: '127.0.0.1', path: '/', sameSite: 'Lax' });
    await call('Emulation.setDeviceMetricsOverride', { width: SIZE[0], height: SIZE[1], deviceScaleFactor: 2, mobile: true });
    await call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await call('Page.addScriptToEvaluateOnNewDocument', { source: HOOK });
    await call('Page.navigate', { url: `${BASE}/?d=${DAY}&h=${HOUR}` });
    await waitFor("document.querySelector('.room-slot.ready')");
    await delay(1500);
    if (CPU > 1) await call('Emulation.setCPUThrottlingRate', { rate: CPU });

    const box = await evaluate(`(() => { const r = document.querySelector('.room-canvas').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
    const touch = (type, points) => call('Input.dispatchTouchEvent', { type, touchPoints: points });

    async function windowOf(label, ms, action) {
      const start = await evaluate('window.__fps.frames.length');
      const wall0 = Date.now();
      await action();
      const rest = ms - (Date.now() - wall0);
      if (rest > 0) await delay(rest);
      const wall = Date.now() - wall0;
      const frames = await evaluate(`window.__fps.frames.slice(${start})`);
      const intervals = frames.slice(1).map((f, i) => f.at - frames[i].at);
      return {
        label,
        wallMs: wall,
        frames: frames.length,
        fps: round(frames.length / (wall / 1000), 1),
        frameIntervalMsP50: round(pct(intervals, 50), 1),
        frameIntervalMsP95: round(pct(intervals, 95), 1),
        renderCallbackMsAvg: round(frames.reduce((a, f) => a + f.ms, 0) / Math.max(1, frames.length), 1)
      };
    }

    const cx = Math.round(box.x + box.w / 2);
    const cy = Math.round(box.y + box.h / 2);
    const results = [];
    results.push(await windowOf('idle (people breathing, screens)', 3000, async () => {}));
    results.push(await windowOf('quarter turn (animation)', 1600, async () => {
      await evaluate("document.querySelectorAll('.room-turn')[1].click(); true");
    }));
    results.push(await windowOf('one-finger drag (pan)', 3000, async () => {
      await touch('touchStart', [{ x: cx, y: cy }]);
      for (let i = 1; i <= 30; i += 1) {
        await touch('touchMove', [{ x: cx - i * 3, y: cy + Math.round(i * 1.5) }]);
        await delay(60);
      }
      await touch('touchEnd', []);
    }));
    results.push(await windowOf('two-finger pinch (zoom 1 to ~2)', 3000, async () => {
      await touch('touchStart', [{ x: cx - 30, y: cy }, { x: cx + 30, y: cy }]);
      for (let i = 1; i <= 25; i += 1) {
        await touch('touchMove', [{ x: cx - 30 - i * 4, y: cy }, { x: cx + 30 + i * 4, y: cy }]);
        await delay(60);
      }
      await touch('touchEnd', []);
    }));
    const report = { size: SIZE.join('x'), dpr: 2, cpuThrottle: CPU, results };
    if (OUT_JSON) {
      await mkdir(path.dirname(path.resolve(OUT_JSON)), { recursive: true });
      await writeFile(OUT_JSON, JSON.stringify(report, null, 2));
    }
    console.log(JSON.stringify(report, null, 2));
  } finally {
    chrome.kill();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
