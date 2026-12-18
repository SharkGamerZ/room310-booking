#!/usr/bin/env node
/**
 * Render the character baseline: every habbo person glb through the app's real
 * pixel pass, idle off, as PNG panels plus a SHA-256 manifest.
 *
 *   node scripts/characters/baseline.mjs                  # render all into docs/characters/baseline
 *   node scripts/characters/baseline.mjs --check          # render into scratch, compare with the manifest
 *   node scripts/characters/baseline.mjs --only matteo,francesco --out some/dir
 *
 * Seated people (archive/legacy-people/people/*.glb) and standing variants
 * (archive/legacy-people/standing/*.glb, mug and point poses included) each get
 * 11 panels: face close-ups at a 3 px art pixel, body views at 3 px and the
 * 2 px room crop at four azimuths (the standing room crop is the day-mockup
 * scale). Layout: <out>/<seated|standing>/<key>/<panel>.png and <out>/manifest.json.
 *
 * Browser PNGs are decoded and written again by our own encoder (scripts/
 * characters/png.mjs): smaller files and the bytes depend only on the pixels.
 * The same panels, rendered from assembled characters into another folder,
 * are what pixel-diff.mjs compares against this baseline.
 *
 * Environment: CHROME_BIN (default: first of thorium, chromium, chrome found),
 * BASELINE_PORT (vite, default 5231), CHARACTERS_SCRATCH (scratch folder,
 * default design-shots/.scratch in the repo; gitignored).
 */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng } from './png.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// T20: the baked per-person glbs moved to archive/legacy-people (the baseline PNGs are committed).
const HABBO = path.join(ROOT, 'archive/legacy-people');
const DEFAULT_OUT = path.join(ROOT, 'docs/characters/baseline');
const VITE = path.join(ROOT, 'node_modules/.bin/vite');
const PORT = Number(process.env.BASELINE_PORT ?? 5231);
const DEBUG_PORT = PORT + 4160;
const BASE = `http://127.0.0.1:${PORT}`;
const PAGE = `${BASE}/scripts/characters/baseline.html`;
const SCRATCH = process.env.CHARACTERS_SCRATCH
  ? path.resolve(process.env.CHARACTERS_SCRATCH)
  : path.join(ROOT, 'design-shots/.scratch');
const VIEW_W = 1400;
const VIEW_H = 1000;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

function parseArgs(argv) {
  const args = { out: DEFAULT_OUT, only: null, variant: null, check: false, glbDir: HABBO };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check') args.check = true;
    else if (arg === '--out') args.out = path.resolve(argv[++i]);
    else if (arg === '--only') args.only = new Set(argv[++i].split(','));
    else if (arg === '--variant') args.variant = argv[++i];
    else if (arg === '--glb-dir') args.glbDir = path.resolve(argv[++i]);
    else throw new Error(`unknown argument ${arg}`);
  }
  if (args.variant && !['seated', 'standing'].includes(args.variant)) {
    throw new Error('--variant must be seated or standing');
  }
  return args;
}

function findBrowser() {
  const candidates = [
    process.env.CHROME_BIN,
    '/opt/thorium-browser-avx2/thorium',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome'
  ].filter(Boolean);
  const found = candidates.find((file) => existsSync(file));
  if (!found) {
    throw new Error('no Chrome, Chromium or Thorium found; set CHROME_BIN to the executable');
  }
  return found;
}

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

async function waitFor(cdp, session, expression, timeout = 120000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      if (await evaluate(cdp, session, `Boolean(${expression})`)) return;
    } catch {
      // The execution context disappears while a navigation commits.
    }
    await delay(100);
  }
  throw new Error(`timeout waiting for ${expression}`);
}

async function serverReady() {
  try {
    const response = await fetch(PAGE, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch {
    return false;
  }
}

async function startVite() {
  const child = spawn('nice', ['-n', '19', VITE, '--port', String(PORT), '--strictPort'], {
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

async function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  const deadline = Date.now() + 2000;
  while (child.exitCode === null && Date.now() < deadline) await delay(50);
  if (child.exitCode === null) child.kill('SIGKILL');
}

async function listGlbs(dir) {
  const names = (await readdir(dir)).filter((name) => name.endsWith('.glb')).sort();
  return names.map((name) => name.slice(0, -4));
}

/** Panel classes for the diff thresholds: room crops are strict, the rest are looser. */
const panelClass = (kind) => (kind === 'room' ? 'room' : 'sheet');

async function capturePanel(cdp, session, job, panel, run) {
  const url =
    `${PAGE}?glb=${encodeURIComponent(job.glbUrl)}&variant=${job.variant}` +
    `&panel=${encodeURIComponent(panel.name)}&run=${run}`;
  await cdp.send('Page.navigate', { url }, session);
  await waitFor(
    cdp,
    session,
    `new URLSearchParams(location.search).get('run') === ${JSON.stringify(run)} &&` +
      ' (window.__baselineReady === true || Boolean(window.__baselineError))'
  );
  const error = await evaluate(cdp, session, 'window.__baselineError ?? null');
  if (error) throw new Error(`${job.variant}/${job.key}/${panel.name}: ${error}`);
  await delay(200);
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
  if (!rect) throw new Error(`${job.key}/${panel.name}: no canvas`);
  const clip = {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    scale: 1
  };
  if (clip.width !== panel.width || clip.height !== panel.height) {
    throw new Error(
      `${job.key}/${panel.name}: canvas is ${clip.width}x${clip.height}, expected ${panel.width}x${panel.height}`
    );
  }
  const { data } = await cdp.send(
    'Page.captureScreenshot',
    { format: 'png', fromSurface: true, captureBeyondViewport: false, clip },
    session
  );
  const decoded = decodePng(Buffer.from(data, 'base64'));
  return encodePng(decoded.width, decoded.height, decoded.data);
}

async function renderAll(args, outDir) {
  const jobs = [];
  for (const variant of ['seated', 'standing']) {
    if (args.variant && args.variant !== variant) continue;
    const folder = variant === 'seated' ? 'people' : 'standing';
    const dir = path.join(args.glbDir, folder);
    for (const key of await listGlbs(dir)) {
      if (args.only && !args.only.has(key)) continue;
      jobs.push({
        variant,
        key,
        file: path.join(dir, `${key}.glb`),
        glbUrl: `/${path.relative(ROOT, path.join(dir, `${key}.glb`)).split(path.sep).join('/')}`
      });
    }
  }
  if (jobs.length === 0) throw new Error('no glbs matched');
  // The dev server serves the repo root: /archive/legacy-people/people/x.glb (public/ files lose the prefix).
  for (const job of jobs) {
    job.glbUrl = job.glbUrl.replace(/^\/public/, '');
  }

  let vite = null;
  if (await serverReady()) console.log(`using vite at ${BASE}`);
  else {
    console.log(`starting vite at ${BASE}`);
    vite = await startVite();
  }

  await mkdir(SCRATCH, { recursive: true });
  const profile = path.join(SCRATCH, `profile-${process.pid}-${Date.now()}`);
  let chromeLog = '';
  const chrome = spawn(
    'nice',
    [
      '-n',
      '19',
      findBrowser(),
      '--headless=new',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--password-store=basic',
      '--use-mock-keychain',
      '--enable-unsafe-swiftshader',
      '--hide-scrollbars',
      `--window-size=${VIEW_W},${VIEW_H}`,
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${profile}`,
      'about:blank'
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
  chrome.stderr.on('data', (data) => {
    chromeLog = (chromeLog + data).slice(-20000);
  });

  const items = {};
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
    if (!version) throw new Error(`browser did not start\n${chromeLog}`);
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
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: VIEW_W, height: VIEW_H, deviceScaleFactor: 1, mobile: false },
      sessionId
    );

    const panelLists = {};
    for (const variant of ['seated', 'standing']) {
      const run = `index-${variant}-${Date.now()}`;
      await cdp.send(
        'Page.navigate',
        { url: `${PAGE}?variant=${variant}&panel=index&run=${run}` },
        sessionId
      );
      await waitFor(
        cdp,
        sessionId,
        `new URLSearchParams(location.search).get('run') === ${JSON.stringify(run)} &&` +
          ' window.__baselineReady === true'
      );
      panelLists[variant] = await evaluate(cdp, sessionId, 'window.__baselinePanels');
    }

    for (const job of jobs) {
      const glbBytes = await readFile(job.file);
      for (const panel of panelLists[job.variant]) {
        const run = `${Date.now()}-${job.key}-${panel.name}`;
        const png = await capturePanel(cdp, sessionId, job, panel, run);
        const id = `${job.variant}/${job.key}/${panel.name}`;
        const file = path.join(outDir, `${id}.png`);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, png);
        items[id] = {
          class: panelClass(panel.kind),
          width: panel.width,
          height: panel.height,
          bytes: png.length,
          sha256: sha256(png),
          glb: path.relative(ROOT, job.file).split(path.sep).join('/'),
          glbSha256: sha256(glbBytes)
        };
      }
      console.log(`${job.variant}/${job.key}: ${panelLists[job.variant].length} panels`);
    }
    ws.close();
  } finally {
    await stopChild(chrome);
    try {
      await rm(profile, { recursive: true, force: true });
    } catch {
      // The browser may hold the profile a moment longer; the next run uses a new folder.
    }
    await stopChild(vite);
  }
  return items;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const outDir = args.check
    ? path.join(SCRATCH, `baseline-check-${Date.now()}`)
    : args.out;
  await mkdir(outDir, { recursive: true });
  const items = await renderAll(args, outDir);

  if (args.check) {
    const manifest = JSON.parse(await readFile(path.join(DEFAULT_OUT, 'manifest.json'), 'utf8'));
    const mismatches = [];
    for (const [id, item] of Object.entries(items)) {
      const want = manifest.items[id];
      if (!want) mismatches.push(`${id}: not in the manifest`);
      else if (want.sha256 !== item.sha256) mismatches.push(`${id}: pixels differ`);
    }
    console.log(`checked ${Object.keys(items).length} panels against docs/characters/baseline/manifest.json`);
    if (mismatches.length > 0) {
      console.error(mismatches.join('\n'));
      process.exit(1);
    }
    console.log('OK: baseline renders match the manifest');
    return;
  }

  // A partial run (--only, --variant) merges into the existing manifest.
  const manifestPath = path.join(outDir, 'manifest.json');
  let merged = {};
  if (existsSync(manifestPath) && (args.only || args.variant)) {
    merged = JSON.parse(await readFile(manifestPath, 'utf8')).items;
  }
  Object.assign(merged, items);
  const sorted = Object.fromEntries(Object.entries(merged).sort(([a], [b]) => a.localeCompare(b)));
  const manifest = {
    version: 1,
    background: '#f2efe6',
    note:
      'Idle off, palette snap off. class room = 2 px art pixel room crop, sheet = 3 px close-ups and body. ' +
      'Regenerate with node scripts/characters/baseline.mjs; verify with --check.',
    items: sorted
  };
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`wrote ${Object.keys(sorted).length} panels and manifest.json to ${outDir}`);
}

await main();
