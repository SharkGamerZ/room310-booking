// Pre-rendered art for the Raspberry Pi display (tv-pi/): the habbo room from one fixed
// isometric view, drawn once here so the Pi never needs WebGL.
//
//   node scripts/tv-pi/build-art.mjs            full build into public/tv-pi/
//   node scripts/tv-pi/build-art.mjs --quick    a few frames only (checks the tooling, ~1 min)
//
// What it does (headless Thorium with software GL, the same tooling as scripts/fighter):
//   1. starts Vite on TV_ART_PORT (default 5391) and opens scripts/tv-pi/render.html,
//      which mounts the real room (view 0, 646 x 560, pixel ratio 1) and is driven from here;
//   2. the empty room at every office hour 07..19 (daylight follows the hour), plus the same
//      hours with the December tree (a small overlay patch is cut from the difference);
//   3. every person seated on every seat (11 looks x 10 seats), one at a time, and the two
//      visitors (De Sensi, Pontarelli) in 8 headings x (stand, talk, 3 walk poses);
//   4. a depth map: for every pixel how far toward the camera the nearest surface stands,
//      so a walker can pass behind a desk;
//   5. scripts/tv-pi/pack_art.py cuts the sprites out (difference against the empty room),
//      quantises them to small palettes and writes public/tv-pi/ with layout.json and
//      manifest.json (versioned, with sha256 per file).
//
// Raw frames go to design-shots/tv-pi/raw/ (gitignored). Run it again after the room glb, a
// person or the camera changes, then commit public/tv-pi/.
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { delay, launchChrome, newPage } from '../fighter/cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.TV_ART_PORT ?? 5391);
const BASE = `http://127.0.0.1:${PORT}`;
const RAW = process.env.TV_ART_RAW ?? path.join(ROOT, 'design-shots/tv-pi/raw');
const OUT = process.env.TV_ART_OUT ?? path.join(ROOT, 'public/tv-pi');
// Device pixel ratio of the render: the art pixel stays 2 device px, so at 2 the room is drawn on a grid
// twice as fine (a face gets four times the pixels) and every picture is 1292 x 1120. 1 gives the old art.
const SCALE = Number(process.env.TV_ART_SCALE ?? 2);
const QUICK = process.argv.includes('--quick');

const HOURS = QUICK ? [8, 12, 19] : [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
/** Reference hour of every sprite: the hour of the empty room they are cut out of. */
const REF_HOUR = 12;
const NORMAL_DATE = '2026-06-10';
const DECEMBER_DATE = '2026-12-10';

/** [file key, name the room shows, guest?] */
const PEOPLE = [
  ['lorenzo', 'Lorenzo', false],
  ['matteo', 'Matteo', false],
  ['chiara', 'Chiara', false],
  ['francesco', 'Francesco', false],
  ['vladimiro', 'Vladimiro', false],
  ['elia', 'Elia', false],
  ['marco', 'Marco', false],
  ['andrea', 'Andrea', false],
  ['taha', 'Taha', false],
  ['saverio', 'Saverio', false],
  ['guest', 'Guest', true]
];
const VISITORS = ['desensi', 'pontarelli'];
/**
 * The idle frames of a seated person (rest is the plain seat sprite). The angles are larger than the web's
 * (a 1.5 % breath and 8 degree head turns would not change one art pixel), so they read at this size.
 */
const IDLE_POSES = [
  ['in', { torsoScaleY: 1.07 }],
  ['hl', { headYaw: -0.32 }],
  ['hr', { headYaw: 0.32 }],
  ['ta', { armRX: 0.16, armLX: -0.12 }],
  ['tb', { armRX: -0.16, armLX: 0.12 }]
];
/** The live monitors: frames 1..N-1 of a loop of N frames, SCREEN_STEP seconds apart (frame 0 is the rest sprite). */
const SCREEN_FRAMES = 6;
const SCREEN_STEP = 0.5;
/** Heading k = yaw k * 45 degrees; 0 faces +z (the door). */
const HEADINGS = 8;
/** Where the walkers are drawn for the cut-out: open floor in front of the door, nothing hides it. */
const WALK_REF = { x: 3.0, z: 3.0 };
const WALK_POSES = [
  ['stand', { phase: null }],
  ['talk', { phase: null, gesture: true }],
  ['w0', { phase: 0 }],
  ['w1', { phase: Math.PI / 2 }],
  ['w2', { phase: (3 * Math.PI) / 2 }]
];

async function serverReady() {
  try {
    return (await fetch(`${BASE}/scripts/tv-pi/render.html`, { signal: AbortSignal.timeout(1500) })).ok;
  } catch {
    return false;
  }
}

async function startVite() {
  const child = spawn(path.join(ROOT, 'node_modules/.bin/vite'), ['--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 480; i += 1) {
    if (await serverReady()) return child;
    if (child.exitCode !== null) throw new Error(`vite exited ${child.exitCode}\n${log}`);
    await delay(125);
  }
  child.kill('SIGTERM');
  throw new Error(`vite did not start\n${log}`);
}

const pad = (n) => String(n).padStart(2, '0');

await rm(RAW, { recursive: true, force: true });
await mkdir(RAW, { recursive: true });

let vite = null;
if (!(await serverReady())) vite = await startVite();
const chrome = await launchChrome({ debugPort: PORT + 4000, profile: path.join(RAW, '.profile'), width: 800, height: 700 });
const started = Date.now();
try {
  const page = await newPage(chrome.cdp, { width: 646, height: 560, scale: SCALE });
  await page.goto(`${BASE}/scripts/tv-pi/render.html?dpr=${SCALE}`);
  await page.waitFor('window.__tvArtReady === true');
  await page.evaluate(`window.tvArt.init(${JSON.stringify(NORMAL_DATE)})`);

  const shot = async (name) => {
    await writeFile(path.join(RAW, `${name}.png`), await page.screenshot({ x: 0, y: 0, width: 646, height: 560 }));
  };

  // 1. the empty room, every hour (and December)
  for (const hour of HOURS) {
    await page.evaluate(`window.tvArt.bg(${hour})`);
    await shot(`bg-h${pad(hour)}`);
  }
  await page.evaluate(`window.tvArt.setDate(${JSON.stringify(DECEMBER_DATE)})`);
  for (const hour of HOURS) {
    await page.evaluate(`window.tvArt.bg(${hour})`);
    await shot(`bgdec-h${pad(hour)}`);
  }
  await page.evaluate(`window.tvArt.setDate(${JSON.stringify(NORMAL_DATE)})`);
  console.log(`backgrounds done, ${Math.round((Date.now() - started) / 1000)} s`);

  // 2. the camera and where things are
  await page.evaluate(`window.tvArt.bg(${REF_HOUR})`);
  const meta = await page.evaluate(`(() => {
    const p = (x, y, z) => window.tvArt.project(x, y, z);
    return {
      size: window.tvArt.size,
      origin: p(0, 0, 0), ex: p(1, 0, 0), ey: p(0, 1, 0), ez: p(0, 0, 1),
      seats: window.tvArt.seats(),
      plans: window.tvArt.plans(),
      stride: window.tvArt.stride
    };
  })()`);
  const depth = await page.evaluate('window.tvArt.depthMap()');
  await writeFile(path.join(RAW, 'depth-g.b64'), depth.g);
  await writeFile(path.join(RAW, 'depth-h.b64'), depth.h);
  meta.depthScale = depth.scale;
  await page.evaluate(`window.tvArt.bg(${REF_HOUR})`);
  await shot('bg-ref');

  // 3. seated people
  const seats = QUICK ? [1, 6] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const people = QUICK ? PEOPLE.slice(0, 2) : PEOPLE;
  for (const [key, name, guest] of people) {
    for (const seat of seats) {
      await page.evaluate(`window.tvArt.seated(${JSON.stringify(name)}, ${guest}, ${seat}, ${REF_HOUR})`);
      await shot(`seat-${key}-${seat}`);
      for (const [pose, frame] of IDLE_POSES) {
        await page.evaluate(`window.tvArt.repose(${JSON.stringify(frame)})`);
        await shot(`idle-${key}-${seat}-${pose}`);
      }
      for (let j = 1; j < SCREEN_FRAMES; j += 1) {
        await page.evaluate(`window.tvArt.repose(${JSON.stringify({ screenSeconds: j * SCREEN_STEP })})`);
        await shot(`idle-${key}-${seat}-s${j}`);
      }
    }
    console.log(`seated ${key}, ${Math.round((Date.now() - started) / 1000)} s`);
  }

  // 4. walkers: the reference bg once more, then every pose
  await page.evaluate(`window.tvArt.bg(${REF_HOUR})`);
  await shot('bg-walk-ref');
  const headings = QUICK ? [0, 3] : Array.from({ length: HEADINGS }, (_, k) => k);
  // The two visitors with every pose; the office people (who walk in and out when a booking starts or
  // ends) without the talking gesture.
  const walkers = QUICK ? [...VISITORS.slice(0, 1), people[0][0]] : [...VISITORS, ...PEOPLE.map(([key]) => key)];
  for (const key of walkers) {
    const poses = VISITORS.includes(key) ? WALK_POSES : WALK_POSES.filter(([name]) => name !== 'talk');
    for (const heading of headings) {
      const yaw = (heading * Math.PI) / 4;
      for (const [pose, extra] of poses) {
        const spec = { key, x: WALK_REF.x, z: WALK_REF.z, yaw, phase: extra.phase, gesture: extra.gesture ?? false };
        await page.evaluate(`window.tvArt.walker(${JSON.stringify(spec)})`);
        await shot(`walk-${key}-${heading}-${pose}`);
      }
    }
    console.log(`walker ${key}, ${Math.round((Date.now() - started) / 1000)} s`);
  }
  // Two more positions of one walker: the build checks the projection against them.
  for (const [i, spot] of [[0, { x: 2.0, z: 2.3 }], [1, { x: 4.0, z: 3.4 }]]) {
    const spec = { key: VISITORS[0], x: spot.x, z: spot.z, yaw: 0, phase: null, gesture: false };
    await page.evaluate(`window.tvArt.walker(${JSON.stringify(spec)})`);
    await shot(`check-${i}`);
    meta[`check${i}`] = { ...spot, project: await page.evaluate(`window.tvArt.project(${spot.x}, 0, ${spot.z})`) };
  }
  await page.evaluate('window.tvArt.bg(12)');

  meta.scale = SCALE;
  meta.hours = HOURS;
  meta.refHour = REF_HOUR;
  meta.walkRef = WALK_REF;
  meta.walkPoses = WALK_POSES.map(([name]) => name);
  meta.headings = HEADINGS;
  meta.people = people.map(([key]) => key);
  meta.visitors = walkers;
  meta.seatNumbers = seats;
  meta.idlePoses = IDLE_POSES.map(([name]) => name);
  meta.screenFrames = SCREEN_FRAMES;
  meta.screenStep = SCREEN_STEP;
  meta.tree = await page.evaluate('window.tvArt.tree()');
  await writeFile(path.join(RAW, 'meta.json'), JSON.stringify(meta, null, 1));
  await page.close();
} finally {
  await chrome.close();
  if (vite) {
    vite.kill('SIGTERM');
    await delay(300);
  }
}

const packed = spawnSync('python3', ['-I', path.join(ROOT, 'scripts/tv-pi/pack_art.py'), RAW, OUT], { stdio: 'inherit' });
if (packed.status !== 0) process.exit(packed.status ?? 1);
console.log(`done in ${Math.round((Date.now() - started) / 1000)} s`);
