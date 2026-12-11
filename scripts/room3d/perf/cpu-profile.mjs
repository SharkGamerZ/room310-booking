// Sampling CPU profile of the room's steady state (idle frames), unthrottled.
//   ROOM_BASE=http://127.0.0.1:8844 THEME=habbo node scripts/room3d/perf/cpu-profile.mjs
// Prints the top self-time functions. Reuses the page flow of measure.mjs by
// importing nothing: it is a small standalone CDP client.
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_BIN ?? '/opt/thorium-browser-avx2/thorium';
const BASE = process.env.ROOM_BASE ?? 'http://127.0.0.1:8844';
const THEME = process.env.THEME ?? 'habbo';
const PORT = Number(process.env.CDP_PORT ?? 9346);
const SHOT_DAY = process.env.SHOT_DAY ?? '2026-12-10';
const MODE = process.env.MODE ?? 'idle'; // idle | pan
const USER_DIR = path.join(os.tmpdir(), `a4-cpu-profile-${Date.now()}`);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

let id = 0;
const pending = new Map();
let ws;
function send(method, params = {}, sessionId) {
  const msgId = ++id;
  ws.send(JSON.stringify({ id: msgId, method, params, ...(sessionId ? { sessionId } : {}) }));
  return new Promise((resolve, reject) => pending.set(msgId, { resolve, reject }));
}

await mkdir(USER_DIR, { recursive: true });
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${USER_DIR}`, 'about:blank'], { stdio: 'ignore' });
try {
  let version;
  for (let i = 0; i < 100 && !version; i += 1) {
    try { version = await fetch(`http://127.0.0.1:${PORT}/json/version`).then((r) => r.json()); } catch { await delay(100); }
  }
  ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
    }
  });
  const res = await fetch(`${BASE}/api/join`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: 'room310', name: 'Theme Shot Viewer', confirm: true }) });
  const pair = (res.headers.getSetCookie()[0] ?? '').split(';')[0];
  const cookie = { name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1) };
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
  for (const d of ['Page', 'Runtime', 'Network', 'Profiler']) await send(`${d}.enable`, {}, s);
  await send('Network.setCookie', { ...cookie, domain: '127.0.0.1', path: '/', sameSite: 'Lax' }, s);
  await send('Emulation.setDeviceMetricsOverride', { width: 600, height: 900, deviceScaleFactor: 2, mobile: false }, s);
  const ev = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, s)).result?.value;
  const waitFor = async (expression, t = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < t) { if (await ev(`Boolean(${expression})`)) return; await delay(50); } throw new Error('timeout ' + expression); };
  await send('Page.navigate', { url: `${BASE}/` }, s);
  await waitFor("document.readyState === 'complete'");
  await ev(`localStorage.setItem('room310.theme', ${JSON.stringify(THEME)}); true`);
  await send('Page.navigate', { url: `${BASE}/` }, s);
  await waitFor("document.querySelector('.view-toggle')");
  const day = Number(SHOT_DAY.slice(8, 10));
  await ev(`[...document.querySelectorAll('.day')].find((c) => c.querySelector('b')?.textContent.trim() === '${day}')?.click(); true`);
  await delay(500);
  await ev(`(() => { const i = document.querySelector('input[type=range][aria-label="Hour"]'); if (i) { i.value = '8'; i.dispatchEvent(new Event('input', { bubbles: true })); } return true; })()`);
  await ev(`[...document.querySelectorAll('.view-toggle button')].find((b) => b.textContent.trim() === 'Room')?.click(); true`);
  await waitFor("document.querySelector('.room-view')");
  await waitFor("!document.querySelector('.room-loading')");
  await delay(4000);
  await send('Profiler.setSamplingInterval', { interval: 200 }, s);
  await send('Profiler.start', {}, s);
  if (MODE === 'pan') {
    const box = await ev(`(() => { const r = document.querySelector('.room-canvas').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 }, s);
    const t0 = Date.now(); let i = 0;
    while (Date.now() - t0 < 4000) {
      i += 1; const a = (i / 20) * Math.PI;
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x + Math.cos(a) * 60, y: box.y + Math.sin(a) * 40, button: 'left', buttons: 1 }, s);
      await delay(16);
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 }, s);
  } else {
    await delay(5000);
  }
  const { profile } = await send('Profiler.stop', {}, s);
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  const dt = profile.timeDeltas;
  profile.samples.forEach((nodeId, k) => {
    const n = byId.get(nodeId);
    const f = n.callFrame;
    const key = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber}`;
    self.set(key, (self.get(key) ?? 0) + (dt[k] ?? 0));
  });
  const total = [...self.values()].reduce((a, b) => a + b, 0);
  const idle = [...self.entries()].filter(([k]) => /^\((idle|program|garbage collector)\)/.test(k)).reduce((a, [, v]) => a + v, 0);
  console.log(`mode ${MODE} theme ${THEME}: sampled ${(total / 1000).toFixed(0)} ms, idle+program ${(idle / 1000).toFixed(0)} ms`);
  for (const [k, v] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 28)) {
    console.log(`${(v / 1000).toFixed(1).padStart(8)} ms  ${k}`);
  }
} finally {
  chrome.kill('SIGTERM');
}
