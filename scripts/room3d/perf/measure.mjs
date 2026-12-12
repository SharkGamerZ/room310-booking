// Phone-class performance probe for the 3D room, against a built app.
//
//   ROOM_BASE=http://127.0.0.1:8844 THEME=habbo PROFILE=phone LABEL=before \
//     OUT_JSON=/abs/path/before-habbo-phone.json node scripts/room3d/perf/measure.mjs
//
// It starts headless Thorium (SwiftShader GL: GPU time is meaningless, the
// draw-call, triangle, texture and main-thread numbers are what count), joins
// as a shot account, opens the Room view and records: network requests and
// bytes after the click, time to first scene frame, draws / triangles per
// frame, texture memory, and main-thread cost while idle, panning and turning.
// The day with bookings is picked the same way capture-a4.mjs does (the
// seeded shot day) so the avatars and props load.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_BIN ?? '/opt/thorium-browser-avx2/thorium';
const BASE = process.env.ROOM_BASE ?? 'http://127.0.0.1:8844';
const THEME = process.env.THEME ?? 'habbo';
const PROFILE_NAME = process.env.PROFILE ?? 'phone';
const LABEL = process.env.LABEL ?? 'run';
const PORT = Number(process.env.CDP_PORT ?? 9345);
const SHOT_DAY = process.env.SHOT_DAY ?? '2026-12-10';
const OUT_JSON = process.env.OUT_JSON;
const USER_DIR = path.join(os.tmpdir(), `a4-measure-profile-${Date.now()}`);

/** Device profiles. cpu = Chrome CPU throttle, net = Lighthouse "slow 4G". */
const PROFILES = {
  // Mid-range phone class: 4x CPU, 1.6 Mbit/s, 150 ms. Narrow window above
  // the app's phone breakpoint so the Room view shows (it hides below 600).
  phone: { width: 600, height: 900, dpr: 2, cpu: 4, net: { latency: 150, down: 1.6e6 / 8, up: 0.75e6 / 8 } },
  // Same box, no throttling: what the code costs on this machine.
  fast: { width: 600, height: 900, dpr: 2, cpu: 1, net: null },
  desktop: { width: 1280, height: 800, dpr: 1, cpu: 1, net: null }
};
const profile = PROFILES[PROFILE_NAME];
if (!profile) throw new Error(`unknown PROFILE ${PROFILE_NAME}`);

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

/** Injected before any page script: counts GL work and rAF frames. */
const HOOK = `(() => {
  const P = (window.__perf = {
    draws: 0, tris: 0, frames: [], texBytes: 0, texCount: 0, rbBytes: 0,
    uploads: 0, firstSceneDrawAt: null, sceneDrawThreshold: 40,
    bigFrames: 0, longTasks: [], rafCalls: 0, timers: 0, glCalls: 0
  });
  const bpp = (gl, fmt) => {
    const t = {
      [gl.RGBA8]: 4, [gl.SRGB8_ALPHA8]: 4, [gl.RGBA16F]: 8, [gl.RGBA32F]: 16, [gl.RGB8]: 3,
      [gl.R8]: 1, [gl.RG8]: 2, [gl.DEPTH_COMPONENT24]: 4, [gl.DEPTH_COMPONENT16]: 2,
      [gl.DEPTH_COMPONENT32F]: 4, [gl.DEPTH24_STENCIL8]: 4, [gl.R11F_G11F_B10F]: 4,
      [gl.RGBA]: 4, [gl.RGB]: 3, [gl.RGB565]: 2, [gl.RGBA4]: 2, [gl.RGB5_A1]: 2
    };
    return t[fmt] ?? 4;
  };
  for (const proto of [WebGL2RenderingContext.prototype]) {
    // Every GL call counts: driver and command-buffer overhead is per call.
    for (const key of Object.getOwnPropertyNames(proto)) {
      const desc = Object.getOwnPropertyDescriptor(proto, key);
      if (key === 'constructor' || !desc || typeof desc.value !== 'function') continue;
      const fn = desc.value;
      proto[key] = function (...args) { P.glCalls += 1; return fn.apply(this, args); };
    }
    for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) {
      const original = proto[name];
      proto[name] = function (...args) {
        P.draws += 1;
        const count = name.startsWith('drawElements') ? args[1] : name === 'drawRangeElements' ? args[4] : args[2];
        if (args[0] === this.TRIANGLES) P.tris += Math.floor(count / 3);
        return original.apply(this, args);
      };
    }
    const texStorage2D = proto.texStorage2D;
    proto.texStorage2D = function (target, levels, fmt, w, h) {
      let bytes = 0;
      for (let l = 0; l < levels; l += 1) bytes += Math.max(1, w >> l) * Math.max(1, h >> l) * bpp(this, fmt);
      P.texBytes += bytes; P.texCount += 1;
      return texStorage2D.apply(this, arguments);
    };
    const texImage2D = proto.texImage2D;
    proto.texImage2D = function (target, level, fmt, a, b) {
      // (target, level, internalformat, width, height, border, format, type, data)
      // or (target, level, internalformat, format, type, source)
      if (arguments.length >= 9 && level === 0 && typeof a === 'number') {
        P.texBytes += a * b * bpp(this, fmt); P.texCount += 1;
      } else if (level === 0 && arguments[5] && arguments[5].width) {
        P.texBytes += arguments[5].width * arguments[5].height * bpp(this, fmt); P.texCount += 1;
      }
      return texImage2D.apply(this, arguments);
    };
    const rbs = proto.renderbufferStorageMultisample;
    proto.renderbufferStorageMultisample = function (target, samples, fmt, w, h) {
      P.rbBytes += w * h * bpp(this, fmt) * Math.max(1, samples);
      return rbs.apply(this, arguments);
    };
    const rb = proto.renderbufferStorage;
    proto.renderbufferStorage = function (target, fmt, w, h) {
      P.rbBytes += w * h * bpp(this, fmt);
      return rb.apply(this, arguments);
    };
  }
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((ts) => {
    P.rafCalls += 1;
    const d0 = P.draws, t0 = P.tris, g0 = P.glCalls, s = performance.now();
    cb(ts);
    const d = P.draws - d0;
    if (d > 0) {
      const end = performance.now();
      P.frames.push({ at: s, ms: end - s, draws: d, tris: P.tris - t0, gl: P.glCalls - g0 });
      if (d >= P.sceneDrawThreshold) {
        P.bigFrames += 1;
        if (P.firstSceneDrawAt === null) P.firstSceneDrawAt = s;
      }
    }
  });
  const st = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...rest) => st(typeof fn === 'function' ? (...a) => { P.timers += 1; return fn(...a); } : fn, ms, ...rest);
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) P.longTasks.push({ at: e.startTime, ms: e.duration });
    }).observe({ entryTypes: ['longtask'] });
  } catch {}
})();`;

async function sessionCookie(name) {
  const response = await fetch(`${BASE}/api/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: 'room310', name, confirm: true })
  });
  if (!response.ok) throw new Error(`join failed: ${response.status}`);
  const pair = (response.headers.getSetCookie?.()[0] ?? '').split(';')[0];
  const index = pair.indexOf('=');
  return { name: pair.slice(0, index), value: pair.slice(index + 1) };
}

async function evaluate(cdp, session, expression) {
  const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session);
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result?.value;
}

async function waitFor(cdp, session, expression, timeout = 90000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(cdp, session, `Boolean(${expression})`)) return Date.now() - started;
    await delay(50);
  }
  throw new Error(`timeout waiting for ${expression}`);
}

async function metrics(cdp, session) {
  const { metrics: list } = await cdp.send('Performance.getMetrics', {}, session);
  return Object.fromEntries(list.map((m) => [m.name, m.value]));
}

const pct = (values, p) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
};
const round = (n, d = 1) => (n === null || n === undefined ? null : Number(n.toFixed(d)));

/** Run `action` for `ms` and summarise main-thread cost and frames inside. */
async function window_(cdp, session, ms, action) {
  const m0 = await metrics(cdp, session);
  const f0 = await evaluate(cdp, session, 'window.__perf.frames.length');
  const w0 = await evaluate(cdp, session, 'window.__perf.rafCalls + window.__perf.timers');
  const d0 = await evaluate(cdp, session, 'window.__perf.draws');
  const wall0 = Date.now();
  await action(ms);
  const wall = Date.now() - wall0;
  const m1 = await metrics(cdp, session);
  const frames = await evaluate(cdp, session, `window.__perf.frames.slice(${f0})`);
  const d1 = await evaluate(cdp, session, 'window.__perf.draws');
  const w1 = await evaluate(cdp, session, 'window.__perf.rafCalls + window.__perf.timers');
  const task = m1.TaskDuration - m0.TaskDuration;
  const script = m1.ScriptDuration - m0.ScriptDuration;
  const intervals = frames.slice(1).map((f, i) => f.at - frames[i].at);
  return {
    wallMs: wall,
    frames: frames.length,
    fps: round(frames.length / (wall / 1000), 1),
    wakeupsPerSec: round((w1 - w0) / (wall / 1000), 1),
    mainThreadBusyPct: round((task / (wall / 1000)) * 100, 1),
    scriptPct: round((script / (wall / 1000)) * 100, 1),
    renderCbMsAvg: round(frames.reduce((a, f) => a + f.ms, 0) / Math.max(1, frames.length), 2),
    renderCbMsP95: round(pct(frames.map((f) => f.ms), 95), 2),
    frameIntervalMsP50: round(pct(intervals, 50), 1),
    frameIntervalMsP95: round(pct(intervals, 95), 1),
    // drawsPerFrame also counts draws made outside a rAF callback (atlas paints, shader warm-up), so it
    // swings between runs; drawsInFrameP50 is the draw count of one rendered frame, the number to compare.
    drawsPerFrame: frames.length ? round((d1 - d0) / frames.length, 1) : 0,
    drawsInFrameP50: round(pct(frames.map((f) => f.draws), 50), 1),
    drawsOutsideFrames: (d1 - d0) - frames.reduce((a, f) => a + f.draws, 0),
    glCallsPerFrame: frames.length ? Math.round(frames.reduce((a, f) => a + f.gl, 0) / frames.length) : 0,
    trisPerFrame: frames.length ? Math.round(frames.reduce((a, f) => a + f.tris, 0) / frames.length) : 0
  };
}

async function main() {
  await mkdir(USER_DIR, { recursive: true });
  const chrome = spawn(
    CHROME,
    [
      '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--password-store=basic',
      '--use-mock-keychain', '--enable-unsafe-swiftshader', '--disable-background-networking',
      `--remote-debugging-port=${PORT}`, `--user-data-dir=${USER_DIR}`, 'about:blank'
    ],
    { stdio: ['ignore', 'ignore', 'ignore'] }
  );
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
    const cdp = new CDP(ws);
    const cookie = await sessionCookie('Theme Shot Viewer');

    const { browserContextId } = await cdp.send('Target.createBrowserContext');
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    for (const domain of ['Page', 'Runtime', 'Network', 'Performance']) await cdp.send(`${domain}.enable`, {}, sessionId);
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true }, sessionId);
    await cdp.send('Network.setCookie', { ...cookie, domain: '127.0.0.1', path: '/', sameSite: 'Lax' }, sessionId);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: profile.width, height: profile.height, deviceScaleFactor: profile.dpr, mobile: false
    }, sessionId);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: HOOK }, sessionId);
    await evaluate(cdp, sessionId, '1'); // keep the session warm

    // The 3D room is on by default; clear any ?room3d=0 opt-out stored on the origin.
    await cdp.send('Page.navigate', { url: `${BASE}/` }, sessionId);
    await waitFor(cdp, sessionId, "document.readyState === 'complete'");
    await evaluate(cdp, sessionId, `localStorage.removeItem('room310.room3d'); true`);

    // Throttling applies from the measured load on.
    if (profile.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu }, sessionId);
    if (profile.net) {
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false, latency: profile.net.latency,
        downloadThroughput: profile.net.down, uploadThroughput: profile.net.up
      }, sessionId);
    }

    const requests = new Map();
    let recording = false;
    cdp.on((message) => {
      if (message.sessionId !== sessionId) return;
      const { method, params } = message;
      if (!recording) return;
      if (method === 'Network.requestWillBeSent') {
        requests.set(params.requestId, { url: params.request.url, start: params.timestamp, type: params.type, decoded: 0, encoded: 0, end: null });
      } else if (method === 'Network.dataReceived') {
        const r = requests.get(params.requestId);
        if (r) r.decoded += params.dataLength;
      } else if (method === 'Network.loadingFinished') {
        const r = requests.get(params.requestId);
        if (r) {
          r.encoded = params.encodedDataLength;
          r.end = params.timestamp;
        }
      }
    });

    // --- measured load: app shell first, then the Room click ---
    recording = true;
    const navAt = Date.now();
    await cdp.send('Page.navigate', { url: `${BASE}/` }, sessionId);
    await waitFor(cdp, sessionId, "document.querySelector('.view-toggle')");
    const shellMs = Date.now() - navAt;
    const shellRequests = requests.size;
    const shellEncoded = [...requests.values()].reduce((a, r) => a + r.encoded, 0);

    // Pick the shot day with bookings, 08:00, before the room opens.
    const day = Number(SHOT_DAY.slice(8, 10));
    await evaluate(cdp, sessionId, `(() => {
      const tab = [...document.querySelectorAll('.day')].find((c) => c.querySelector('b')?.textContent.trim() === '${day}');
      tab?.click(); return Boolean(tab);
    })()`);
    await delay(500);
    await evaluate(cdp, sessionId, `(() => {
      const input = document.querySelector('input[type=range][aria-label="Hour"]');
      if (input && input.value !== '8') { input.value = '8'; input.dispatchEvent(new Event('input', { bubbles: true })); }
      return true;
    })()`);
    await delay(300);

    const before = requests.size;
    const clickAt = await evaluate(cdp, sessionId, `(() => {
      const t = performance.now();
      [...document.querySelectorAll('.view-toggle button')].find((b) => b.textContent.trim() === 'Room')?.click();
      return t;
    })()`);
    await waitFor(cdp, sessionId, "document.querySelector('.room-view')");
    await waitFor(cdp, sessionId, "!document.querySelector('.room-loading')");
    const readyAt = await evaluate(cdp, sessionId, 'performance.now()');
    await waitFor(cdp, sessionId, 'window.__perf.firstSceneDrawAt !== null');
    const firstSceneAt = await evaluate(cdp, sessionId, 'window.__perf.firstSceneDrawAt');
    // Let avatars and props arrive.
    await delay(profile.net ? 12000 : 5000);
    recording = false;

    const room = [...requests.values()].slice(before);
    const roomOnly = room.filter((r) => r.end !== null);
    const allDone = [...requests.values()].filter((r) => r.end !== null);
    const byKind = (re) => roomOnly.filter((r) => re.test(r.url));
    const sum = (list, key) => list.reduce((a, r) => a + r[key], 0);
    const glbs = byKind(/\.glb(\?|$)/);
    const js = byKind(/\.js(\?|$)/);
    const json = byKind(/\.json(\?|$)/);

    // --- steady state ---
    const idle = await window_(cdp, sessionId, 6000, (ms) => delay(ms));

    const box = await evaluate(cdp, sessionId, `(() => {
      const r = document.querySelector('.room-canvas').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    const pan = await window_(cdp, sessionId, 3000, async (ms) => {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 }, sessionId);
      const start = Date.now();
      let i = 0;
      while (Date.now() - start < ms) {
        i += 1;
        const a = (i / 20) * Math.PI;
        await cdp.send('Input.dispatchMouseEvent', {
          type: 'mouseMoved', x: box.x + Math.cos(a) * 60, y: box.y + Math.sin(a) * 40, button: 'left', buttons: 1
        }, sessionId);
        await delay(16);
      }
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 }, sessionId);
    });

    const turn = await window_(cdp, sessionId, 1200, async (ms) => {
      await evaluate(cdp, sessionId, `document.querySelector('.room-turn[aria-label="Turn right"]').click(); true`);
      await delay(ms);
    });

    // Hidden tab: the loop must stop. Emulate by overriding visibility.
    const memory = await evaluate(cdp, sessionId, `(() => {
      const c = document.querySelector('.room-canvas');
      return { canvasW: c.width, canvasH: c.height, texBytes: window.__perf.texBytes, texCount: window.__perf.texCount, rbBytes: window.__perf.rbBytes };
    })()`);
    const m = await metrics(cdp, sessionId);
    const longTasks = await evaluate(cdp, sessionId, 'window.__perf.longTasks');

    const result = {
      label: LABEL, theme: THEME, profile: PROFILE_NAME, profileConfig: profile, shotDay: SHOT_DAY,
      shell: { ms: shellMs, requests: shellRequests, encodedBytes: shellEncoded },
      room: {
        clickToReadyMs: round(readyAt - clickAt, 0),
        clickToFirstSceneFrameMs: round(firstSceneAt - clickAt, 0),
        requests: roomOnly.length,
        decodedBytes: sum(roomOnly, 'decoded'),
        encodedBytes: sum(roomOnly, 'encoded'),
        glbRequests: glbs.length,
        glbBytes: sum(glbs, 'encoded'),
        glbDecodedBytes: sum(glbs, 'decoded'),
        jsBytes: sum(js, 'encoded'),
        jsDecodedBytes: sum(js, 'decoded'),
        jsonRequests: json.length,
        requestList: roomOnly.map((r) => ({ url: r.url.replace(BASE, ''), encoded: r.encoded, decoded: r.decoded }))
      },
      allTransferredBytes: sum(allDone, 'encoded'),
      idle, pan, turn,
      gpuMemory: {
        ...memory,
        defaultFramebufferBytes: memory.canvasW * memory.canvasH * 4 * 2,
        textureBytesApprox: memory.texBytes + memory.rbBytes
      },
      jsHeapMB: round(m.JSHeapUsedSize / 1048576, 1),
      longTasks: { count: longTasks.length, totalMs: round(longTasks.reduce((a, t) => a + t.ms, 0), 0) }
    };

    const text = JSON.stringify(result, null, 2);
    if (OUT_JSON) {
      await mkdir(path.dirname(OUT_JSON), { recursive: true });
      await writeFile(OUT_JSON, text);
      console.log('wrote', OUT_JSON);
    }
    console.log(text);
    ws.close();
  } finally {
    chrome.kill('SIGTERM');
  }
}

await main();
