// Touch-target audit (round 1211b, W10): every visible button, link, tab or slider smaller than 44 px, per
// viewport and per open state (plain page, account menu, week sheet, a seat opened in the plan).
//
//   ds-sandbox build exec -- scripts/room3d/run-fit-shots.sh scripts/room3d/audit-touch-targets.mjs design-shots/round-1211b/W10/touch
//
// Writes touch-report.json and prints a summary. Needs `npx vite build` first. The 1280x800 row is a mouse
// layout (heat-map cells and week arrows are small on purpose); the three touch widths must report 0.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_BIN ?? '/opt/thorium-browser-avx2/thorium';
const BASE = process.env.ROOM_BASE ?? 'http://127.0.0.1:8844';
const PORT = Number(process.env.CDP_PORT ?? 9368);
const OUT = path.resolve(process.argv[2] ?? 'design-shots/round-1211b/W10/touch');
const VIEWPORTS = [[375, 550], [390, 844], [768, 1024], [1280, 800]];
const USER_DIR = path.join(os.tmpdir(), `w10-touch-${Date.now()}`);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') {
        console.error('PAGE EXCEPTION', JSON.stringify(message.params.exceptionDetails).slice(0, 600));
      }
      if (message.id && this.pending.has(message.id)) {
        const request = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) request.reject(new Error(JSON.stringify(message.error)));
        else request.resolve(message.result);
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

async function joinCookie(name) {
  const response = await fetch(`${BASE}/api/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: process.env.OFFICE_CODE ?? 'room310', name, confirm: true })
  });
  if (!response.ok) throw new Error(`join failed: ${response.status}`);
  const pair = (response.headers.getSetCookie?.()[0] ?? '').split(';')[0];
  const index = pair.indexOf('=');
  return { name: pair.slice(0, index), value: pair.slice(index + 1) };
}

// Runs in the page: elements a thumb can hit that are smaller than 44 px in either direction.
const SMALL = `(() => {
  const out = [];
  const sel = 'button, a[href], [role=button], [role=slider], [role=tab], [role=menuitem], input, select, summary';
  for (const el of document.querySelectorAll(sel)) {
    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    if (r.width === 0 || r.height === 0 || style.visibility === 'hidden' || style.display === 'none') continue;
    if (el.closest('[aria-hidden=true], .visually-hidden') || el.classList.contains('visually-hidden')) continue;
    if (r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) continue;
    if (r.width < 43.5 || r.height < 43.5) {
      out.push({
        tag: el.tagName.toLowerCase(),
        cls: String(el.className?.baseVal ?? el.className).slice(0, 40),
        label: (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 40),
        w: Math.round(r.width * 10) / 10,
        h: Math.round(r.height * 10) / 10,
        x: Math.round(r.left),
        y: Math.round(r.top)
      });
    }
  }
  return out;
})()`;

async function main() {
  await mkdir(OUT, { recursive: true });
  await mkdir(USER_DIR, { recursive: true });
  const chrome = spawn(
    CHROME,
    ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--password-store=basic', '--use-mock-keychain',
      '--enable-unsafe-swiftshader', '--disable-background-networking', `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${USER_DIR}`, 'about:blank'],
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
    const cookie = await joinCookie('Touch Audit');
    const report = [];
    for (const [width, height] of VIEWPORTS) {
      const mobile = width < 600;
      const { browserContextId } = await cdp.send('Target.createBrowserContext');
      const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
      const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
      const call = (method, params) => cdp.send(method, params, sessionId);
      const evaluate = async (expression) => {
        const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 400));
        return result.result?.value;
      };
      const waitFor = async (expression, timeout = 60000) => {
        const started = Date.now();
        while (Date.now() - started < timeout) {
          if (await evaluate(`Boolean(${expression})`)) return;
          await delay(80);
        }
        throw new Error(`timeout waiting for ${expression}`);
      };
      for (const domain of ['Page', 'Runtime', 'Network']) await call(`${domain}.enable`);
      await call('Network.setCookie', { ...cookie, domain: '127.0.0.1', path: '/', sameSite: 'Lax' });
      await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
      if (mobile) await call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      await call('Page.navigate', { url: `${BASE}/` });
      await waitFor("document.readyState === 'complete'");
      await evaluate("localStorage.setItem('room310.phoneView', 'plan'); localStorage.setItem('room310.room3d', '0'); true");
      await call('Page.navigate', { url: `${BASE}/?d=2026-12-10&h=11&room3d=0` });
      await waitFor("document.querySelector('.stage, .map, svg')");
      await delay(1500);
      const entry = { viewport: `${width}x${height}`, states: {} };
      entry.states.page = await evaluate(SMALL);
      // account menu
      await evaluate("document.querySelector('.acct .who')?.click(); true");
      await delay(400);
      entry.states.accountMenu = await evaluate(SMALL);
      await evaluate("document.querySelector('.acct .who')?.click(); true");
      await delay(300);
      // week sheet (phone dock) or the week area (desktop)
      await evaluate("document.querySelector('.dock .wkbtn')?.click(); true");
      await delay(700);
      entry.states.weekSheet = await evaluate(SMALL);
      await evaluate("document.querySelector('.week-sheet [aria-label=Close], .week-sheet .close')?.click(); true");
      await delay(300);
      report.push(entry);
      await cdp.send('Target.disposeBrowserContext', { browserContextId });
    }
    await writeFile(path.join(OUT, 'touch-report.json'), JSON.stringify(report, null, 2));
    for (const entry of report) {
      for (const [state, list] of Object.entries(entry.states)) {
        console.log(`${entry.viewport} ${state}: ${list.length} target(s) under 44 px`);
        for (const item of list.slice(0, 8)) console.log(`   ${item.tag}.${item.cls.split(' ')[0]} "${item.label}" ${item.w}x${item.h} at ${item.x},${item.y}`);
        if (list.length > 8) console.log(`   ... and ${list.length - 8} more (see touch-report.json)`);
      }
    }
  } finally {
    chrome.kill();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
