// Room screenshots through the dev mockup page (room3d-day.html), which uses
// the app's renderer, scene, avatar layer and name chips. The shipped app hides
// the 3D room (SHOW_ROOM_3D) and the phone layout never shows it, so this is
// the way to see the room at phone and desktop scale.
//
// Usage:
//   SHEET_PORT=5441 nice -n 19 node scripts/room3d/habbo/room-capture.mjs <outDir> [avatarScale]
//
// Writes room-desktop-hNN-vN.png (1280x800 @1x), room-desktop2x... (dpr 2),
// room-phone-... (390x844 @3x) and zoomed variants. Starts Vite when nothing
// listens on SHEET_PORT.
import { spawn } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CHROME = process.env.CHROME_BIN ?? '/opt/thorium-browser-avx2/thorium';
const VITE = path.join(ROOT, 'node_modules/.bin/vite');
const PORT = Number(process.env.SHEET_PORT ?? 5199);
const BASE = `http://127.0.0.1:${PORT}`;
const DEBUG_PORT = PORT + 4180;
const PROFILE = `/tmp/opencode/room310-roomcap-profile-${PORT}`;
const OUT = path.resolve(process.argv[2] ?? path.join(ROOT, 'design-shots/room3d/avatars'));
const AVATAR_SCALE = process.argv[3];

/** [name, width, height, dpr, query] */
const JOBS = (process.env.ROOM_JOBS ? JSON.parse(process.env.ROOM_JOBS) : null) ?? [
  ['desktop-h12-v0', 1280, 800, 1, 'hour=12&view=0'],
  ['desktop-h10-v1', 1280, 800, 1, 'hour=10&view=1'],
  ['desktop-h14-v2', 1280, 800, 1, 'hour=14&view=2'],
  ['desktop-h11-v3', 1280, 800, 1, 'hour=11&view=3'],
  ['desktop-zoom-h12', 1280, 800, 1, 'hour=12&view=0&zoom=2.5'],
  ['phone-h12-v0', 390, 844, 3, 'hour=12&view=0'],
  ['phone-h10-v1', 390, 844, 3, 'hour=10&view=1'],
  ['phone1x-h12-v0', 390, 844, 1, 'hour=12&view=0']
];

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
    return (await fetch(`${BASE}/room3d-day.html`, { signal: AbortSignal.timeout(1500) })).ok;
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
await rm(PROFILE, { recursive: true, force: true });
const chrome = spawn(
  'nice',
  [
    '-n', '19', CHROME, '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader', '--hide-scrollbars',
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
    const extra = AVATAR_SCALE ? `&avatarScale=${AVATAR_SCALE}` : '';
    await cdp.send(
      'Page.navigate',
      { url: `${BASE}/room3d-day.html?${query}${extra}&run=${run}` },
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
      if (Date.now() - t0 > 240000) throw new Error(`timeout ${name}`);
      await delay(150);
    }
    await delay(900);
    const { data } = await cdp.send(
      'Page.captureScreenshot',
      { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 } },
      sessionId
    );
    const file = path.join(OUT, `room-${name}.png`);
    await writeFile(file, Buffer.from(data, 'base64'));
    console.log('wrote', file);
  }
  ws.close();
} finally {
  chrome.kill('SIGTERM');
  if (vite) vite.kill('SIGTERM');
  await delay(500);
  await rm(PROFILE, { recursive: true, force: true }).catch(() => {});
}
