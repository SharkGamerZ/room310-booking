// Capture one habbo character sheet through the app's real pixel pass.
//
// Usage:
//   nice -n 19 node scripts/room3d/habbo/sheet-capture.mjs matteo
//
// The script starts Vite on 127.0.0.1:5199 when nothing is listening there,
// drives headless Thorium over CDP, writes one PNG per panel plus sheet.png
// under design-shots/characters/<key>/. Vite and the browser run under
// `nice -n 19`; panels are captured strictly one at a time.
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
const DEBUG_PORT = Number(process.env.SHEET_DEBUG_PORT ?? PORT + 4160);
const PROFILE = `/tmp/opencode/room310-sheet-profile-${PORT}`;
const COMPOSE = path.join(ROOT, 'scripts/room3d/habbo/sheet_compose.py');
const VIEW_W = 1400;
const VIEW_H = 1000;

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

async function waitFor(cdp, session, expression, timeout = 90000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      if (await evaluate(cdp, session, `Boolean(${expression})`)) return;
    } catch {
      // The execution context disappears while a navigation commits.
    }
    await delay(120);
  }
  throw new Error(`timeout waiting for ${expression}`);
}

async function serverReady() {
  try {
    const response = await fetch(`${BASE}/scripts/room3d/habbo/sheet.html`, {
      signal: AbortSignal.timeout(1500)
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function startVite() {
  const child = spawn(
    NICE,
    ['-n', '19', VITE, '--port', String(PORT), '--strictPort'],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }
  );
  let log = '';
  child.stdout.on('data', (data) => {
    log += data;
  });
  child.stderr.on('data', (data) => {
    log += data;
  });
  for (let i = 0; i < 240; i += 1) {
    if (await serverReady()) return { child, log: () => log };
    if (child.exitCode !== null) {
      const hint = log.includes('another Vite dev process')
        ? '\nA Vite server for this project already runs elsewhere; set SHEET_BASE to its URL.'
        : '';
      throw new Error(`vite exited with ${child.exitCode}${hint}\n${log}`);
    }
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
    while (child.exitCode === null && Date.now() < deadline) {
      await delay(50);
    }
    if (child.exitCode === null) child.kill('SIGKILL');
  })();
}

async function capturePanel(cdp, session, key, panel, run, outDir) {
  const url =
    `${BASE}/scripts/room3d/habbo/sheet.html?key=${encodeURIComponent(key)}` +
    `&panel=${encodeURIComponent(panel.name)}&run=${run}`;
  await cdp.send('Page.navigate', { url }, session);
  await waitFor(
    cdp,
    session,
    `new URLSearchParams(location.search).get('run') === ${JSON.stringify(run)} &&` +
      ' (window.__sheetReady === true || Boolean(window.__sheetError))'
  );
  const error = await evaluate(cdp, session, 'window.__sheetError ?? null');
  if (error) throw new Error(`${panel.name}: ${error}`);
  await delay(250);
  const rect = await evaluate(
    cdp,
    session,
    `(() => {
      const canvas = document.querySelector('canvas');
      if (!canvas) return null;
      const r = canvas.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    })()`
  );
  if (!rect) throw new Error(`${panel.name}: no canvas`);
  const clip = {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    scale: 1
  };
  if (clip.width !== panel.width || clip.height !== panel.height) {
    throw new Error(
      `${panel.name}: canvas is ${clip.width}x${clip.height}, expected ` +
        `${panel.width}x${panel.height}`
    );
  }
  const { data } = await cdp.send(
    'Page.captureScreenshot',
    { format: 'png', fromSurface: true, captureBeyondViewport: false, clip },
    session
  );
  const file = path.join(outDir, `${panel.name}.png`);
  await writeFile(file, Buffer.from(data, 'base64'));
  console.log(`panel ${panel.name} ${clip.width}x${clip.height}`);
  return file;
}

async function main() {
  const key = process.argv[2];
  if (!key || !/^[a-z0-9-]+$/.test(key)) {
    throw new Error('usage: node scripts/room3d/habbo/sheet-capture.mjs <key>');
  }
  const outDir = path.join(ROOT, 'design-shots/characters', key);
  await mkdir(outDir, { recursive: true });

  let viteChild = null;
  if (await serverReady()) {
    console.log(`using vite at ${BASE}`);
  } else {
    console.log(`starting vite at ${BASE}`);
    const started = await startVite();
    viteChild = started.child;
  }

  await rm(PROFILE, { recursive: true, force: true });
  let chromeLog = '';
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
      `--window-size=${VIEW_W},${VIEW_H}`,
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${PROFILE}`,
      'about:blank'
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
  chrome.stderr.on('data', (data) => {
    chromeLog += data;
    if (chromeLog.length > 20000) chromeLog = chromeLog.slice(-20000);
  });

  try {
    let version;
    for (let i = 0; i < 150; i += 1) {
      try {
        version = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`).then((r) =>
          r.json()
        );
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
    const { sessionId } = await cdp.send('Target.attachToTarget', {
      targetId,
      flatten: true
    });
    cdp.on((message) => {
      if (message.sessionId !== sessionId) return;
      if (message.method === 'Runtime.exceptionThrown') {
        console.error('PAGE EXCEPTION', JSON.stringify(message.params.exceptionDetails));
      }
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        console.error('PAGE CONSOLE', JSON.stringify(message.params.args));
      }
    });
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: VIEW_W, height: VIEW_H, deviceScaleFactor: 1, mobile: false },
      sessionId
    );

    // The index page publishes the panel order and captions, so the capture
    // script never keeps a second copy of the layout.
    const indexRun = `index-${Date.now()}`;
    const indexUrl =
      `${BASE}/scripts/room3d/habbo/sheet.html?key=${encodeURIComponent(key)}` +
      `&panel=index&run=${indexRun}`;
    await cdp.send('Page.navigate', { url: indexUrl }, sessionId);
    await waitFor(
      cdp,
      sessionId,
      `new URLSearchParams(location.search).get('run') === ${JSON.stringify(indexRun)} &&` +
        ' window.__sheetReady === true'
    );
    const panels = await evaluate(cdp, sessionId, 'window.__sheetPanels');
    const baseMeta = await evaluate(cdp, sessionId, 'window.__sheetMeta');
    if (!Array.isArray(panels) || panels.length === 0) {
      throw new Error('sheet page published no panels');
    }
    console.log(`${baseMeta.name}: ${panels.length} panels`);

    for (let i = 0; i < panels.length; i += 1) {
      const run = `${Date.now()}-${i}`;
      await capturePanel(cdp, sessionId, key, panels[i], run, outDir);
    }

    const rows = { face: [], body: [], room: [] };
    for (const panel of panels) {
      rows[panel.row].push({ file: `${panel.name}.png`, caption: panel.caption });
    }
    const meta = {
      key,
      name: baseMeta.name,
      date: baseMeta.date,
      rows
    };
    await writeFile(path.join(outDir, 'sheet-meta.json'), `${JSON.stringify(meta, null, 2)}\n`);

    console.log('composing sheet');
    const composed = spawnSync(
      'python3',
      ['-I', COMPOSE, '--key', key, '--dir', outDir],
      { cwd: ROOT, stdio: 'inherit' }
    );
    if (composed.status !== 0) {
      throw new Error(`sheet_compose.py exited with ${composed.status}`);
    }
    ws.close();
  } finally {
    await stopChild(chrome);
    try {
      await rm(PROFILE, { recursive: true, force: true });
    } catch {
      // Chrome may still hold the profile for a moment; the next run removes it.
    }
    await stopChild(viteChild);
  }
}

await main();
