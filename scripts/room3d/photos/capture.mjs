// Render jobs headlessly: node scripts/room3d/photos/capture.mjs jobs.json
// jobs.json = [{ "out": "path.png", "params": { src, x, y, z, yaw, pitch, roll, hfov, w, h } }]
// Starts Vite on PHOTO_PORT (default 5391) and headless Thorium (CDP), both under nice -n 19.
import { spawn } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CHROME = process.env.CHROME_BIN ?? '/opt/thorium-browser-avx2/thorium';
const VITE = path.join(ROOT, 'node_modules/.bin/vite');
const PORT = Number(process.env.PHOTO_PORT ?? 5391);
const BASE = `http://127.0.0.1:${PORT}`;
const DEBUG_PORT = PORT + 4160;
const PROFILE = process.env.PHOTO_PROFILE ?? path.join(ROOT, '.photo-render-profile');
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map();
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') console.error('PAGE EXCEPTION', JSON.stringify(m.params.exceptionDetails).slice(0, 800));
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') console.error('PAGE ERROR', JSON.stringify(m.params.args).slice(0, 800));
      if (m.id && this.pending.has(m.id)) {
        const p = this.pending.get(m.id); this.pending.delete(m.id);
        m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
      }
    });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id; const msg = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    this.ws.send(JSON.stringify(msg));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}
async function evaluate(cdp, s, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, s);
  return r.result?.value;
}
async function ready() {
  try { return (await fetch(`${BASE}/scripts/room3d/photos/render.html`, { signal: AbortSignal.timeout(1500) })).ok; }
  catch { return false; }
}

const jobs = JSON.parse(await readFile(process.argv[2], 'utf8'));
let vite = null;
if (!(await ready())) {
  vite = spawn('nice', ['-n', '19', VITE, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 240 && !(await ready()); i++) await delay(125);
}
await rm(PROFILE, { recursive: true, force: true });
const chrome = spawn('nice', ['-n', '19', CHROME, '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
  '--enable-unsafe-swiftshader', '--hide-scrollbars', '--window-size=1700,1700',
  `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${PROFILE}`, 'about:blank'], { stdio: 'ignore' });
try {
  let version;
  for (let i = 0; i < 150 && !version; i++) {
    try { version = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`).then((r) => r.json()); }
    catch { await delay(100); }
  }
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res) => ws.addEventListener('open', res, { once: true }));
  const cdp = new CDP(ws);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId: s } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  await cdp.send('Page.enable', {}, s);
  await cdp.send('Runtime.enable', {}, s);
  for (const [i, job] of jobs.entries()) {
    const p = { ...job.params, run: `${Date.now()}-${i}` };
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: p.w, height: p.h, deviceScaleFactor: 1, mobile: false }, s);
    await cdp.send('Page.navigate', { url: `${BASE}/scripts/room3d/photos/render.html?${new URLSearchParams(p)}` }, s);
    const t0 = Date.now();
    for (;;) {
      const st = await evaluate(cdp, s, `new URLSearchParams(location.search).get('run') === '${p.run}' ? (window.__ready ? 'ok' : (window.__error || '')) : ''`);
      if (st === 'ok') break;
      if (st) throw new Error(st);
      if (Date.now() - t0 > 240000) throw new Error('timeout ' + job.out + ' ' + (await evaluate(cdp, s, 'location.href + " " + document.readyState')));
      await delay(150);
    }
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: p.w, height: p.h, scale: 1 } }, s);
    await writeFile(path.resolve(ROOT, job.out), Buffer.from(data, 'base64'));
    console.log('wrote', job.out);
  }
  ws.close();
} finally {
  chrome.kill('SIGTERM');
  if (vite) vite.kill('SIGTERM');
  await delay(500);
  await rm(PROFILE, { recursive: true, force: true }).catch(() => {});
}
