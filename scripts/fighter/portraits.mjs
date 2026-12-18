// Renders the small fighter pictures for the sign-in screen (public/fighters/<key>.png).
//
//   node scripts/fighter/portraits.mjs            all fighters
//   node scripts/fighter/portraits.mjs lorenzo    one
//
// Starts Vite on 127.0.0.1:5188 when nothing answers there, draws each fighter through the
// same stage the screen uses on a magenta backdrop in headless Thorium (software WebGL),
// then scripts/fighter/key_portraits.py turns the backdrop into transparency and trims the
// palette. Raw frames go to design-shots/fighter/raw/ (gitignored); run it again after a
// glb or a head scale changes. Pictures are 240 x 320 and shown at 120 x 160 (2x).
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { delay, launchChrome, newPage } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const KEYS = ['lorenzo', 'matteo', 'chiara', 'francesco', 'vladimiro', 'elia', 'marco', 'andrea', 'taha', 'saverio', 'silvio'];
const PORT = Number(process.env.FIGHTER_PORT ?? 5188);
const BASE = process.env.FIGHTER_BASE ?? `http://127.0.0.1:${PORT}`;
const RAW = path.join(ROOT, 'design-shots/fighter/raw');
const OUT = path.join(ROOT, 'public/fighters');
const W = 240;
const H = 320;

async function serverReady() {
  try {
    return (await fetch(`${BASE}/scripts/fighter/portrait.html`, { signal: AbortSignal.timeout(1500) })).ok;
  } catch {
    return false;
  }
}

async function startVite() {
  const child = spawn(path.join(ROOT, 'node_modules/.bin/vite'), ['--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 240; i += 1) {
    if (await serverReady()) return child;
    if (child.exitCode !== null) throw new Error(`vite exited ${child.exitCode}\n${log}`);
    await delay(125);
  }
  child.kill('SIGTERM');
  throw new Error(`vite did not start\n${log}`);
}

const wanted = process.argv.slice(2);
const keys = wanted.length > 0 ? wanted : KEYS;
await mkdir(RAW, { recursive: true });
await mkdir(OUT, { recursive: true });

let vite = null;
if (!(await serverReady())) vite = await startVite();
const chrome = await launchChrome({ debugPort: PORT + 4000, profile: path.join(RAW, '.profile') });
try {
  const page = await newPage(chrome.cdp, { width: W, height: H });
  for (const key of keys) {
    const run = `${Date.now()}`;
    await page.goto(`${BASE}/scripts/fighter/portrait.html?key=${key}&w=${W}&h=${H}&run=${run}`);
    await page.waitFor(`window.__portraitReady === true || Boolean(window.__portraitError)`);
    const error = await page.evaluate('window.__portraitError ?? null');
    if (error) throw new Error(`${key}: ${error}`);
    await delay(300);
    await writeFile(path.join(RAW, `${key}.png`), await page.screenshot({ x: 0, y: 0, width: W, height: H }));
    console.log('rendered', key);
  }
  await page.close();
} finally {
  await chrome.close();
  if (vite) {
    vite.kill('SIGTERM');
    await delay(300);
  }
}
const keyed = spawnSync('python3', ['-I', path.join(ROOT, 'scripts/fighter/key_portraits.py'), RAW, OUT, ...keys], {
  stdio: 'inherit'
});
if (keyed.status !== 0) process.exit(keyed.status ?? 1);
