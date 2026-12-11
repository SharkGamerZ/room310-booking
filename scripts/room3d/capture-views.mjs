// Room screenshots (Habbo) through the dev page room3d-debug.html (real renderer,
// scene, avatars and name chips; no app, no wrangler).
//
// Usage:
//   SHEET_PORT=5451 nice -n 19 node scripts/room3d/capture-views.mjs <outDir> [prefix] [jobsJson]
//
// Jobs default to the four turnable views at desktop (1440x900) and phone
// (390x844 @2x) size. Query: view, zoom, seats=real, hour, date, zoomseat.
// Starts Vite when nothing listens on SHEET_PORT. The Chrome profile lives in
// design-shots/ (gitignored), a fresh timestamped folder per run.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CHROME = process.env.CHROME_BIN ?? '/opt/thorium-browser-avx2/thorium';
const VITE = path.join(ROOT, 'node_modules/.bin/vite');
const PORT = Number(process.env.SHEET_PORT ?? 5451);
const BASE = `http://127.0.0.1:${PORT}`;
const DEBUG_PORT = PORT + 4180;
const PROFILE = path.join(ROOT, 'design-shots', `profile-capture-${PORT}-${Date.now()}`);
const OUT = path.resolve(process.argv[2] ?? path.join(ROOT, 'design-shots/room3d/views'));
const PREFIX = process.argv[3] ?? 'room';
const PAGE = process.env.PAGE ?? 'room3d-debug.html';

const DEFAULT_JOBS = [0, 1, 2, 3].flatMap((v) => [
  [`desktop-v${v}`, 1440, 900, 1, `view=${v}&hour=12`],
  [`phone-v${v}`, 390, 844, 2, `view=${v}&hour=12`]
]);
const JOBS = process.argv[4] ? JSON.parse(process.argv[4]) : DEFAULT_JOBS;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener('message', (event) => {
      const m = JSON.parse(event.data);
      if (m.method === 'Runtime.exceptionThrown') {
        console.error('PAGE EXCEPTION', JSON.stringify(m.params.exceptionDetails).slice(0, 800));
      }
      if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) {
        console.error('PAGE', m.params.type, JSON.stringify(m.params.args).slice(0, 400));
      }
      if (m.id && this.pending.has(m.id)) {
        const p = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) p.reject(new Error(JSON.stringify(m.error)));
        else p.resolve(m.result);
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

async function evaluate(cdp, session, expression) {
  const r = await cdp.send(
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    session
  );
  return r.result?.value;
}

async function ready() {
  try {
    return (await fetch(`${BASE}/${PAGE}`, { signal: AbortSignal.timeout(1500) })).ok;
  } catch {
    return false;
  }
}

await mkdir(OUT, { recursive: true });
let vite = null;
if (!(await ready())) {
  vite = spawn('nice', ['-n', '19', VITE, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
    cwd: ROOT,
    stdio: 'ignore'
  });
  for (let i = 0; i < 240 && !(await ready()); i += 1) await delay(125);
}
await mkdir(PROFILE, { recursive: true });
const chrome = spawn(
  'nice',
  [
    '-n', '19', CHROME, '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
    '--disable-gpu', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader',
    '--hide-scrollbars', '--ignore-gpu-blocklist', '--ozone-platform=headless', '--no-first-run',
    `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${PROFILE}`, 'about:blank'
  ],
  { stdio: 'ignore' }
);
try {
  let version;
  for (let i = 0; i < 150 && !version; i += 1) {
    try {
      version = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`).then((r) => r.json());
    } catch {
      await delay(100);
    }
  }
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }));
  const cdp = new CDP(ws);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  await cdp.send('Page.enable', {}, sessionId);
  await cdp.send('Runtime.enable', {}, sessionId);
  for (const [name, width, height, dpr, query] of JOBS) {
    const run = `${Date.now()}-${name}`;
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: dpr, mobile: false },
      sessionId
    );
    await cdp.send(
      'Page.navigate',
      { url: `${BASE}/${PAGE}?seats=real&${query}&run=${run}` },
      sessionId
    );
    const t0 = Date.now();
    for (;;) {
      const state = await evaluate(
        cdp,
        sessionId,
        `location.search.includes('run=${run}') ? (window.__ready ? 'ok' : (window.__error || '')) : ''`
      );
      if (state === 'ok') break;
      if (state) throw new Error(state);
      if (Date.now() - t0 > Number(process.env.JOB_TIMEOUT_MS ?? 120000)) throw new Error(`timeout ${name}`);
      await delay(150);
    }
    await delay(1200);
    const { data } = await cdp.send(
      'Page.captureScreenshot',
      { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 } },
      sessionId
    );
    const file = path.join(OUT, `${PREFIX}-${name}.png`);
    await writeFile(file, Buffer.from(data, 'base64'));
    console.log('wrote', file);
  }
  ws.close();
} finally {
  chrome.kill('SIGTERM');
  if (vite) vite.kill('SIGTERM');
}
