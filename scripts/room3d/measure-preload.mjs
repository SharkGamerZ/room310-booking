// Does an early <link rel=preload> of room.glb help? (round 1211b, W10)
//
//   ROOM_BASE=http://127.0.0.1:8844 node scripts/room3d/measure-preload.mjs [runs]
//
// Loads the app with an empty cache on a throttled connection (default 150 ms round trip, 1.6 Mbit/s down,
// like a slow 4G phone) and records, from navigation start: when room.glb is requested and finished, how
// many times it was fetched (2 = the preload was not reused) and when the 3D room drew its first frame
// (the turn buttons become enabled). Run it against a build without the preload
// and one with it and compare the medians. Also prints the cache headers of the big static files.
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';

const CHROME = process.env.CHROME_BIN ?? '/opt/thorium-browser-avx2/thorium';
const BASE = process.env.ROOM_BASE ?? 'http://127.0.0.1:8844';
const PORT = Number(process.env.CDP_PORT ?? 9367);
const RUNS = Number(process.argv[2] ?? 5);
const LATENCY = Number(process.env.LATENCY_MS ?? 150);
const DOWN = Number(process.env.DOWN_KBIT ?? 1600);
const USER_DIR = path.join(os.tmpdir(), `w10-preload-${Date.now()}`);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

class CDP {
  constructor(ws, onEvent) {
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
      } else if (message.method) onEvent(message);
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

async function joinCookie() {
  const response = await fetch(`${BASE}/api/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: process.env.OFFICE_CODE ?? 'room310', name: 'Preload Probe', confirm: true })
  });
  if (!response.ok) throw new Error(`join failed: ${response.status}`);
  const pair = (response.headers.getSetCookie?.()[0] ?? '').split(';')[0];
  const index = pair.indexOf('=');
  return { name: pair.slice(0, index), value: pair.slice(index + 1) };
}

async function main() {
  await mkdir(USER_DIR, { recursive: true });
  const chrome = spawn(
    CHROME,
    ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--password-store=basic', '--use-mock-keychain',
      '--enable-unsafe-swiftshader', '--disable-background-networking', `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${USER_DIR}`, 'about:blank'],
    { stdio: ['ignore', 'ignore', 'ignore'] }
  );
  const events = [];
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
    const cdp = new CDP(ws, (message) => events.push(message));
    const cookie = await joinCookie();
    const headersSeen = new Map();
    const results = {};

    for (const [label, width, height] of [['phone', 390, 844], ['desktop', 1280, 800]]) {
      results[label] = [];
      for (let run = 0; run < RUNS; run += 1) {
        const { browserContextId } = await cdp.send('Target.createBrowserContext');
        const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
        const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
        const call = (method, params) => cdp.send(method, params, sessionId);
        const evaluate = async (expression) => (await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value;
        for (const domain of ['Page', 'Runtime', 'Network']) await call(`${domain}.enable`);
        await call('Network.setCacheDisabled', { cacheDisabled: true });
        await call('Network.setCookie', { ...cookie, domain: '127.0.0.1', path: '/', sameSite: 'Lax' });
        await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: label === 'phone' });
        if (label === 'phone') await call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        await call('Network.emulateNetworkConditions', {
          offline: false, latency: LATENCY, downloadThroughput: (DOWN * 1000) / 8, uploadThroughput: (DOWN * 1000) / 8
        });
        events.length = 0;
        const t0 = Date.now();
        await call('Page.navigate', { url: `${BASE}/?d=2026-12-10&h=11` });
        const readySelector = '.room-turn:not([disabled])'; // enabled once the room has drawn its first frame
        let readyAt = null;
        while (Date.now() - t0 < 120000) {
          if (await evaluate(`Boolean(document.querySelector('${readySelector}'))`)) {
            readyAt = Date.now() - t0;
            break;
          }
          await delay(50);
        }
        await delay(600);
        const glb = new Map();
        for (const message of events.filter((entry) => entry.sessionId === sessionId)) {
          const params = message.params;
          if (message.method === 'Network.requestWillBeSent' && params.request.url.endsWith('/room3d/habbo/room.glb')) {
            glb.set(params.requestId, { start: params.timestamp, startWall: params.wallTime, count: 1 });
          }
          if (message.method === 'Network.responseReceived') {
            const url = params.response.url;
            if (/\/room3d\/.*\.(glb|bin|json)$/.test(url) && !headersSeen.has(url)) {
              headersSeen.set(url, {
                status: params.response.status,
                'cache-control': params.response.headers['cache-control'] ?? params.response.headers['Cache-Control'] ?? null,
                etag: Boolean(params.response.headers.etag ?? params.response.headers.ETag)
              });
            }
          }
        }
        const navStart = events.find((entry) => entry.sessionId === sessionId && entry.method === 'Network.requestWillBeSent' && entry.params.type === 'Document');
        const requests = events.filter((entry) => entry.sessionId === sessionId && entry.method === 'Network.requestWillBeSent' && entry.params.request.url.endsWith('/room3d/habbo/room.glb'));
        const done = events.filter((entry) => entry.sessionId === sessionId && entry.method === 'Network.loadingFinished' && glb.has(entry.params.requestId));
        const startMs = requests.length && navStart ? Math.round((requests[0].params.timestamp - navStart.params.timestamp) * 1000) : null;
        const endMs = done.length && navStart ? Math.round((done[0].params.timestamp - navStart.params.timestamp) * 1000) : null;
        results[label].push({ glbRequestedMs: startMs, glbDoneMs: endMs, glbFetches: requests.length, roomReadyMs: readyAt });
        await cdp.send('Target.disposeBrowserContext', { browserContextId });
      }
    }
    const summary = {};
    for (const [label, list] of Object.entries(results)) {
      const pick = (key) => list.map((entry) => entry[key]).filter((value) => typeof value === 'number');
      summary[label] = {
        glbRequestedMsMedian: median(pick('glbRequestedMs')),
        glbDoneMsMedian: median(pick('glbDoneMs')),
        roomReadyMsMedian: median(pick('roomReadyMs')),
        fetchesOfRoomGlb: [...new Set(list.map((entry) => entry.glbFetches))],
        runs: list
      };
    }
    console.log(JSON.stringify({ latencyMs: LATENCY, downKbit: DOWN, summary, headers: Object.fromEntries(headersSeen) }, null, 2));
  } finally {
    chrome.kill();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
