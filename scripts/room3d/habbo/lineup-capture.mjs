// Capture the seated habbo lineup through the app's real pixel pass.
//
// Usage:
//   SHEET_PORT=5402 nice -n 19 node scripts/room3d/habbo/lineup-capture.mjs [out.png]
//
// Starts Vite on SHEET_PORT when nothing listens there (same rules as
// sheet-capture.mjs), renders lineup.html in headless Thorium, saves one PNG
// per strip under design-shots/characters/lineup/ and composes
// design-shots/characters/lineup.png (or the given path) with
// lineup_compose.py.
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CHROME = process.env.CHROME_BIN ?? '/opt/thorium-browser-avx2/thorium';
const NICE = process.env.NICE_BIN ?? 'nice';
const VITE = path.join(ROOT, 'node_modules/.bin/vite');
const PORT = Number(process.env.SHEET_PORT ?? 5199);
const BASE = process.env.SHEET_BASE ?? `http://127.0.0.1:${PORT}`;
const DEBUG_PORT = Number(process.env.SHEET_DEBUG_PORT ?? PORT + 4170);
const PROFILE = `/tmp/opencode/room310-lineup-profile-${PORT}`;
const PAGE = '/scripts/room3d/habbo/lineup.html';
const STRIPS = path.join(ROOT, 'design-shots/characters/lineup');
const OUT = path.resolve(process.argv[2] ?? path.join(ROOT, 'design-shots/characters/lineup.png'));
const COMPOSE = path.join(ROOT, 'scripts/room3d/habbo/lineup_compose.py');

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const request = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) request.reject(new Error(JSON.stringify(message.error)));
        else request.resolve(message.result);
      } else if (message.method) {
        for (const listener of this.listeners) listener(message);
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

  on(listener) {
    this.listeners.push(listener);
  }
}

async function evaluate(cdp, session, expression) {
  const result = await cdp.send(
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    session
  );
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result?.value;
}

async function serverReady() {
  try {
    const response = await fetch(`${BASE}${PAGE}`, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch {
    return false;
  }
}

async function startVite() {
  const child = spawn(NICE, ['-n', '19', VITE, '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let log = '';
  child.stdout.on('data', (data) => (log += data));
  child.stderr.on('data', (data) => (log += data));
  for (let i = 0; i < 240; i += 1) {
    if (await serverReady()) return child;
    if (child.exitCode !== null) throw new Error(`vite exited with ${child.exitCode}\n${log}`);
    await delay(125);
  }
  child.kill('SIGTERM');
  throw new Error(`vite did not start\n${log}`);
}

function stopChild(child) {
  if (!child || child.exitCode !== null) return Promise.resolve();
  child.kill('SIGTERM');
  const deadline = Date.now() + 2000;
  return (async () => {
    while (child.exitCode === null && Date.now() < deadline) await delay(50);
    if (child.exitCode === null) child.kill('SIGKILL');
  })();
}

async function main() {
  await mkdir(STRIPS, { recursive: true });
  let viteChild = null;
  if (!(await serverReady())) {
    console.log(`starting vite at ${BASE}`);
    viteChild = await startVite();
  } else {
    console.log(`using vite at ${BASE}`);
  }

  await rm(PROFILE, { recursive: true, force: true });
  const chrome = spawn(
    NICE,
    [
      '-n',
      '19',
      CHROME,
      '--headless=new',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--password-store=basic',
      '--use-mock-keychain',
      '--enable-unsafe-swiftshader',
      '--hide-scrollbars',
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${PROFILE}`,
      'about:blank'
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
  let chromeLog = '';
  chrome.stderr.on('data', (data) => {
    chromeLog = (chromeLog + data).slice(-20000);
  });

  try {
    let version;
    for (let i = 0; i < 150; i += 1) {
      try {
        version = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`).then((r) => r.json());
        break;
      } catch {
        await delay(100);
      }
    }
    if (!version) throw new Error(`chrome did not start\n${chromeLog}`);
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    const cdp = new CDP(ws);
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    cdp.on((message) => {
      if (message.sessionId !== sessionId) return;
      if (message.method === 'Runtime.exceptionThrown') {
        console.error('PAGE EXCEPTION', JSON.stringify(message.params.exceptionDetails));
      }
    });
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Page.navigate', { url: `${BASE}${PAGE}?run=${Date.now()}` }, sessionId);

    const started = Date.now();
    while (Date.now() - started < 240000) {
      let state = null;
      try {
        state = await evaluate(
          cdp,
          sessionId,
          'window.__lineupReady === true ? "ready" : (window.__lineupError ?? null)'
        );
      } catch {
        // Context swaps while the navigation commits.
      }
      if (state === 'ready') break;
      if (state) throw new Error(`lineup page failed: ${state}`);
      await delay(250);
    }
    const lineup = await evaluate(cdp, sessionId, 'window.__lineup');
    if (!lineup) throw new Error('lineup page timed out');

    const meta = { people: lineup.people, strips: [] };
    for (const strip of lineup.strips) {
      const file = `${strip.scale}-${strip.azimuth}.png`;
      const base64 = strip.png.replace(/^data:image\/png;base64,/, '');
      await writeFile(path.join(STRIPS, file), Buffer.from(base64, 'base64'));
      const { png, ...rest } = strip;
      meta.strips.push({ ...rest, file });
      console.log(`strip ${file} ${strip.width}x${strip.height}`);
    }
    await writeFile(path.join(STRIPS, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
    ws.close();

    const composed = spawnSync(
      'python3',
      ['-I', COMPOSE, '--dir', STRIPS, '--out', OUT],
      { cwd: ROOT, stdio: 'inherit' }
    );
    if (composed.status !== 0) throw new Error(`lineup_compose.py exited with ${composed.status}`);
  } finally {
    await stopChild(chrome);
    await rm(PROFILE, { recursive: true, force: true }).catch(() => {});
    await stopChild(viteChild);
  }
}

await main();
