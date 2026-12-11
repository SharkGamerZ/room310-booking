#!/usr/bin/env node
/**
 * End-to-end check of the character editor in the real app (task E4).
 *
 *   npx vite build
 *   ds-sandbox build exec -- node scripts/characters/e2e-editor.mjs
 *
 * One process does everything, so it fits one sandbox shell: it applies the local D1 migrations,
 * starts `wrangler dev` (serving dist/), starts a headless Chrome-family browser and drives it with
 * the DevTools protocol. Two signed-in people sit in two separate browser contexts (own cookies),
 * a third context is the admin and a fourth one signs in as a new character.
 *
 * What it proves (each line is printed as PASS or FAIL, the exit code is 1 when one fails):
 *   1. Matteo opens "Edit my character" from the account menu, changes hair and colour, saves.
 *   2. After a reload the editor shows the saved hair and /api/me/look has the override.
 *   3. Chiara saves a look in another context; Matteo's open room refetches /api/looks by itself.
 *   4. The room shows both edited people (screenshot), the diorama still loads no part files.
 *   5. The admin lists both looks, edits Chiara's look and resets Matteo's; Matteo's override is gone.
 *   6. "Add character" on the sign-in screen opens the editor for the new person, who already has the suit look as
 *      their saved look (T20); saving works.
 *   7. T20: the editor is on without any query; ?editor=0 hides it (remembered), ?editor=1 brings it back.
 *   8. No page exception and no console error in any context.
 *
 * Environment: E2E_PORT (wrangler, default 8791), E2E_CDP_PORT (browser, default 9361),
 * CHROME_BIN (default /opt/thorium-browser-avx2/thorium), E2E_OUT (screenshots folder; default
 * design-shots/custom/E4 of the main checkout when it exists, else design-shots/e4), E2E_KEEP_DB=1
 * (do not clear the two test people's looks first).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, openSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const PORT = Number(process.env.E2E_PORT ?? 8791);
const CDP_PORT = Number(process.env.E2E_CDP_PORT ?? 9361);
const CHROME = process.env.CHROME_BIN ?? '/opt/thorium-browser-avx2/thorium';
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = path.resolve(process.env.E2E_OUT ?? 'out/e2e-editor');
const SCRATCH = path.resolve('design-shots/.scratch');
mkdirSync(OUT, { recursive: true });
mkdirSync(SCRATCH, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const pages = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

function devVars() {
  const vars = {};
  for (const file of ['.dev.vars']) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const match = /^([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$/.exec(line.trim());
      if (match) vars[match[1]] = match[2];
    }
  }
  return vars;
}
const VARS = devVars();
const OFFICE_CODE = VARS.OFFICE_CODE ?? 'room310';
const ADMIN_CODE = VARS.ADMIN_CODE ?? '';

// ---------------------------------------------------------------- processes

const children = [];
function run(command, args, logName) {
  const log = openSync(path.join(SCRATCH, logName), 'w');
  const child = spawn(command, args, { stdio: ['ignore', log, log], cwd: ROOT });
  children.push(child);
  return child;
}
function runToEnd(command, args, logName) {
  return new Promise((resolve, reject) => {
    const child = run(command, args, logName);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${command} ${args.join(' ')} exited ${code}`))));
  });
}
function stopAll() {
  for (const child of children) {
    try {
      child.kill('SIGTERM');
    } catch {
      // already gone
    }
  }
}

async function waitForHttp(url, timeoutMs, what) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await sleep(300);
  }
  throw new Error(`${what} did not start in time`);
}

// ---------------------------------------------------------------- HTTP helpers

class Session {
  constructor(name) {
    this.name = name;
    this.cookie = '';
  }
  async request(urlPath, init = {}) {
    const headers = new Headers(init.headers);
    if (this.cookie) headers.set('Cookie', this.cookie);
    if (init.body) headers.set('Content-Type', 'application/json');
    const response = await fetch(`${BASE}${urlPath}`, { ...init, headers });
    for (const cookie of response.headers.getSetCookie?.() ?? []) {
      const pair = cookie.split(';')[0];
      if (pair.startsWith('room310_session=') || pair.startsWith('room310_admin=')) this.cookie = pair;
    }
    const text = await response.text();
    let payload = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      payload = text;
    }
    return { status: response.status, payload };
  }
  async join() {
    const { status, payload } = await this.request('/api/join', {
      method: 'POST',
      body: JSON.stringify({ code: OFFICE_CODE, name: this.name, confirm: true })
    });
    if (status !== 200) throw new Error(`join ${this.name}: ${status} ${JSON.stringify(payload)}`);
  }
  get cookieParts() {
    const index = this.cookie.indexOf('=');
    return { name: this.cookie.slice(0, index), value: this.cookie.slice(index + 1) };
  }
}

function localDate(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function addDays(date, days) {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}
/** The first weekday whose 08:00 slot is still in the future (the shots always show 08:00). */
function shotDate(now = new Date()) {
  let target = now.getHours() < 8 ? localDate(now) : addDays(localDate(now), 1);
  const day = new Date(`${target}T00:00:00Z`).getUTCDay();
  if (day === 6) target = addDays(target, 2);
  if (day === 0) target = addDays(target, 1);
  return target;
}

// ---------------------------------------------------------------- DevTools protocol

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

class Page {
  constructor(cdp, sessionId, label) {
    this.cdp = cdp;
    this.sessionId = sessionId;
    this.label = label;
    this.errors = [];
    this.requests = [];
    cdp.on((message) => {
      if (message.sessionId !== sessionId) return;
      if (message.method === 'Runtime.exceptionThrown') {
        this.errors.push(`exception: ${JSON.stringify(message.params.exceptionDetails).slice(0, 400)}`);
      }
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        this.errors.push(`console.error: ${JSON.stringify(message.params.args).slice(0, 400)}`);
      }
      if (message.method === 'Network.requestWillBeSent') {
        this.requests.push({ url: message.params.request.url, at: Date.now() });
      }
    });
  }
  async eval(expression) {
    const result = await this.cdp.send(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      this.sessionId
    );
    if (result.exceptionDetails) throw new Error(`eval failed: ${JSON.stringify(result.exceptionDetails).slice(0, 300)}`);
    return result.result?.value;
  }
  async wait(expression, timeout = 30000, what = expression) {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      if (await this.eval(`Boolean(${expression})`)) return;
      await sleep(120);
    }
    throw new Error(`[${this.label}] timeout waiting for ${what}`);
  }
  async go(url) {
    await this.cdp.send('Page.navigate', { url }, this.sessionId);
    await this.wait("document.readyState === 'complete'", 30000, 'page load');
  }
  async viewport(width, height, mobile = false) {
    await this.cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile },
      this.sessionId
    );
  }
  async shot(name, clip) {
    await this.eval('document.fonts.ready.then(() => true)');
    await sleep(350);
    const params = { format: 'png', fromSurface: true, captureBeyondViewport: false };
    if (clip) params.clip = { ...clip, scale: 1 };
    const { data } = await this.cdp.send('Page.captureScreenshot', params, this.sessionId);
    const file = path.join(OUT, `${name}.png`);
    writeFileSync(file, Buffer.from(data, 'base64'));
    console.log(`      wrote ${file}`);
    return file;
  }
  /** Click the first element matching `selector` whose text contains `text` (any text when empty). */
  async click(selector, text = '') {
    const ok = await this.eval(`(() => {
      const wanted = ${JSON.stringify(text)};
      const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
        .find((node) => !wanted || (node.textContent || '').includes(wanted));
      if (!el) return false;
      el.scrollIntoView({ block: 'center' });
      el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`[${this.label}] nothing to click: ${selector} ${text}`);
  }
}

async function openPage(cdp, label, { cookie = null, width = 1280, height = 800, mobile = false } = {}) {
  const { browserContextId } = await cdp.send('Target.createBrowserContext');
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  await cdp.send('Page.enable', {}, sessionId);
  await cdp.send('Runtime.enable', {}, sessionId);
  await cdp.send('Network.enable', {}, sessionId);
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true }, sessionId);
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId);
  // Inside the sandbox the machine has no network interface but loopback, so Chrome reports
  // navigator.onLine === false and the app would refuse every write. localhost is all it needs.
  await cdp.send(
    'Page.addScriptToEvaluateOnNewDocument',
    { source: "Object.defineProperty(navigator, 'onLine', { get: () => true });" },
    sessionId
  );
  if (cookie) {
    await cdp.send(
      'Network.setCookie',
      { name: cookie.name, value: cookie.value, domain: '127.0.0.1', path: '/', sameSite: 'Lax' },
      sessionId
    );
  }
  const page = new Page(cdp, sessionId, label);
  await page.viewport(width, height, mobile);
  return page;
}

// ---------------------------------------------------------------- app steps

async function openEditorFromMenu(page) {
  await page.wait("document.querySelector('button.who')", 30000, 'account menu button');
  await page.click('button.who');
  await page.click('[role="menuitem"]', 'Edit my character');
  await page.wait("document.querySelector('.editor .part')", 30000, 'editor part grid');
  // Let the 3D preview mount and draw its first frames.
  await page.wait("document.querySelector('.editor canvas')", 20000, 'preview canvas');
  await sleep(2500);
}

/** Pick another hair part (not a person-specific fit), pick another colour, save. Returns the part name. */
async function editHairAndSave(page, { partIndex = 1, swatchIndex = 5, shot = '' } = {}) {
  await page.click('.cat-tabs [role="tab"]', 'Hair');
  await page.wait("document.querySelector('.editor .part')", 10000, 'hair parts');
  const picked = await page.eval(`(() => {
    const buttons = [...document.querySelectorAll('.editor .part')].filter(
      (b) => b.getAttribute('aria-pressed') === 'false' && !(b.textContent || '').includes('fit')
    );
    const button = buttons[${partIndex}] ?? buttons[0];
    if (!button) return null;
    const name = button.querySelector('.name')?.textContent?.trim() ?? '';
    button.click();
    return name;
  })()`);
  if (!picked) throw new Error(`[${page.label}] no hair part to pick`);
  await sleep(800);
  const swatched = await page.eval(`(() => {
    const swatches = [...document.querySelectorAll('.colors .swatch')].filter(
      (b) => b.getAttribute('aria-pressed') === 'false'
    );
    const swatch = swatches[${swatchIndex}] ?? swatches[0];
    if (!swatch) return null;
    swatch.click();
    return swatch.getAttribute('aria-label');
  })()`);
  await sleep(500);
  if (shot) {
    await page.eval("document.querySelector('.editor .colors')?.scrollIntoView({ block: 'center' }); true");
    await sleep(600);
    await page.shot(shot);
  }
  await page.click('.editor .save');
  await page.wait("document.querySelector('.editor .banner.success') || document.querySelector('.editor .banner.danger')", 15000, 'save result');
  const failed = await page.eval("document.querySelector('.editor .banner.danger')?.textContent?.trim() ?? ''");
  if (failed) throw new Error(`[${page.label}] save failed: ${failed}`);
  return { part: picked, swatch: swatched };
}

async function closeEditor(page) {
  await page.click('.editor button.icon[aria-label="Close editor"]');
  await page.wait("!document.querySelector('.editor')", 10000, 'editor closed');
}

/** Fetch JSON inside the page, with its own cookies. */
function pageJson(page, urlPath) {
  return page.eval(`fetch(${JSON.stringify(urlPath)}, { credentials: 'same-origin', cache: 'no-store' }).then((r) => r.json())`);
}

async function showRoom(page, date) {
  await page.wait("document.querySelector('.day')", 40000, 'week loaded');
  await page.eval(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Room')?.click(); true`);
  await page.wait("document.querySelector('.room-view')", 40000, 'room view');
  await page.wait("!document.querySelector('.room-loading')", 40000, 'room loaded');
  const day = Number(date.slice(8, 10));
  const selected = await page.eval(`(() => {
    const chip = [...document.querySelectorAll('.day')].find((d) => d.querySelector('b')?.textContent.trim() === '${day}');
    if (!chip) return false;
    chip.click();
    return true;
  })()`);
  if (!selected) throw new Error(`[${page.label}] the shot day ${date} is not in the shown week`);
  await page.wait(`[...document.querySelectorAll('.day')].find((d) => d.querySelector('b')?.textContent.trim() === '${day}')?.getAttribute('aria-pressed') === 'true'`, 15000, 'day selected');
  await page.eval(`(() => {
    const input = document.querySelector('input[type="range"][aria-label="Hour"]');
    if (!input) return false;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(input, '8');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(3000);
}

// ---------------------------------------------------------------- main

async function main() {
  console.log(`output folder: ${OUT}`);
  const admin = new Session('admin');

  console.log('applying local migrations and starting wrangler dev ...');
  await runToEnd('npx', ['wrangler', 'd1', 'migrations', 'apply', 'room310', '--local'], 'e4-migrate.log');
  run('npx', ['wrangler', 'dev', '--port', String(PORT), '--inspector-port', String(PORT + 500)], 'e4-wrangler.log');
  await waitForHttp(`${BASE}/api/version`, 90000, 'wrangler dev');

  if (!ADMIN_CODE) throw new Error('ADMIN_CODE is not in .dev.vars');
  const login = await admin.request('/api/admin/login', { method: 'POST', body: JSON.stringify({ code: ADMIN_CODE }) });
  if (login.status !== 200) throw new Error(`admin login failed: ${login.status}`);

  // Start clean: no saved looks for the two people this run edits.
  if (process.env.E2E_KEEP_DB !== '1') {
    for (const slug of ['matteo', 'chiara']) await admin.request(`/api/admin/looks/${slug}`, { method: 'DELETE' });
  }

  // The week: the owner's seat map, so the room has people in it.
  const date = shotDate();
  const seats = [['Andrea', 2], ['Marco', 3], ['Matteo', 6], ['Elia', 7], ['Chiara', 8]];
  const sessions = new Map();
  for (const [name, seat] of seats) {
    const session = new Session(name);
    await session.join();
    sessions.set(name, session);
    const me = await session.request('/api/me');
    const week = await session.request(`/api/week?start=${encodeURIComponent(me.payload.weeks[0])}`);
    for (const booking of week.payload.bookings) {
      if (booking.date === date && booking.personId === week.payload.me.id) {
        await session.request(`/api/bookings/${booking.id}`, { method: 'DELETE' });
      }
    }
    const booked = await session.request('/api/bookings', {
      method: 'POST',
      body: JSON.stringify({ date, seat, startHour: 8, endHour: 19, guest: false, guestName: null })
    });
    if (booked.status >= 300) throw new Error(`booking ${name}: ${booked.status} ${JSON.stringify(booked.payload)}`);
  }
  console.log(`seeded ${seats.length} bookings for ${date}`);

  // The week payload carries looksRev.
  const matteo = sessions.get('Matteo');
  const chiara = sessions.get('Chiara');
  const weekNow = await matteo.request(`/api/week?start=${encodeURIComponent((await matteo.request('/api/me')).payload.weeks[0])}`);
  check('/api/week carries a numeric looksRev', typeof weekNow.payload.looksRev === 'number', String(weekNow.payload.looksRev));

  const chromeProcess = spawn(
    CHROME,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--password-store=basic',
      '--use-mock-keychain',
      '--enable-unsafe-swiftshader',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${path.join(SCRATCH, `e4-profile-${Date.now()}`)}`,
      'about:blank'
    ],
    { stdio: ['ignore', 'ignore', 'ignore'] }
  );
  children.push(chromeProcess);
  let version;
  for (let i = 0; i < 150 && !version; i += 1) {
    try {
      version = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`).then((r) => r.json());
    } catch {
      await sleep(200);
    }
  }
  if (!version) throw new Error('the browser did not start');
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const cdp = new CDP(ws);

  // ---- 1. Matteo edits and saves
  const a = await openPage(cdp, 'matteo', { cookie: matteo.cookieParts });
  pages.push(a);
  await a.go(`${BASE}/?room3d=1&editor=1`);
  await showRoom(a, date);
  await openEditorFromMenu(a);
  await a.shot('editor-1280');
  const before = (await pageJson(a, '/api/me/look')).default?.wear?.hair?.id;
  const edit = await editHairAndSave(a, { partIndex: 2, swatchIndex: 6, shot: 'editor-colours-1280' });
  const mine = (await pageJson(a, '/api/me/look')).override;
  check('Matteo saved a look the server returns as his override', !!mine && mine.wear.hair.id !== before, `hair ${before} -> ${mine?.wear.hair.id}, picked "${edit.part}"`);
  check('the saved override is keyed to his slug and is valid for the room', mine?.id === 'matteo');
  await closeEditor(a);

  // ---- 2. reload, the editor shows the saved hair
  await a.go(`${BASE}/?room3d=1&editor=1`);
  await showRoom(a, date);
  await openEditorFromMenu(a);
  await a.click('.cat-tabs [role="tab"]', 'Hair');
  await sleep(500);
  const pressed = await a.eval("[...document.querySelectorAll('.editor .part[aria-pressed=\"true\"] .name')].map((n) => n.textContent.trim())");
  check('after a reload the editor opens on the saved hair', pressed.includes(edit.part), `worn: ${pressed.join(', ')}`);
  await closeEditor(a);

  // ---- 3. Chiara edits in another context; Matteo's room notices by itself
  const b = await openPage(cdp, 'chiara', { cookie: chiara.cookieParts });
  pages.push(b);
  await b.go(`${BASE}/?room3d=1&editor=1`);
  await showRoom(b, date);
  await openEditorFromMenu(b);
  const mark = Date.now();
  await editHairAndSave(b, { partIndex: 3, swatchIndex: 9 });
  await closeEditor(b);
  let noticed = false;
  for (let i = 0; i < 90 && !noticed; i += 1) {
    noticed = a.requests.some((request) => request.at > mark && request.url.endsWith('/api/looks'));
    if (!noticed) await sleep(1000);
  }
  check("Matteo's open room refetched /api/looks after Chiara's save (looksRev, no reload)", noticed);
  const listing = await pageJson(a, '/api/looks');
  check('a second browser sees both looks in /api/looks', !!listing.looks?.matteo && !!listing.looks?.chiara);

  // ---- 4. the room with two edited people; the diorama keeps baked people
  await sleep(2000);
  await a.shot('room-two-edited-1280');
  const mark3d = Date.now();
  await a.click('.room-style-button', '3D');
  await a.wait("document.querySelector('.room-style-button.active')?.textContent.trim() === '3D'", 30000, '3D style active');
  await sleep(4000);
  await a.shot('room-diorama-baked-1280');
  const dioramaParts = a.requests.filter((r) => r.at > mark3d && r.url.includes('/room3d/habbo/parts/')).length;
  check('the 3D (diorama) style loads no habbo part files (keeps baked people)', dioramaParts === 0, `${dioramaParts} requests`);
  await a.click('.room-style-button', 'Pixel');
  await sleep(1500);

  // ---- 5. admin: list, edit Chiara, reset Matteo
  const c = await openPage(cdp, 'admin', { width: 1100, height: 900 });
  pages.push(c);
  await c.go(`${BASE}/admin?editor=1`);
  await c.eval(`fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: ${JSON.stringify(ADMIN_CODE)} }) }).then((r) => r.status)`);
  await c.go(`${BASE}/admin?editor=1`);
  await c.wait("document.querySelector('#admin-looks-title')", 30000, 'admin Character looks section');
  await c.wait("document.querySelectorAll('.ac-row').length >= 2", 15000, 'two look rows');
  await c.eval("document.querySelector('.ac')?.scrollIntoView({ block: 'start' }); true");
  await sleep(300);
  const box = await c.eval("(() => { const r = document.querySelector('.ac').getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: Math.min(r.height, 800) }; })()");
  await c.shot('admin-characters', box);
  const rowSlugs = await c.eval("[...document.querySelectorAll('.ac-row b')].map((b) => b.textContent.trim())");
  check('the admin section lists the saved looks', rowSlugs.includes('matteo') && rowSlugs.includes('chiara'), rowSlugs.join(', '));

  // admin edits Chiara through the same editor
  const chiaraBefore = (await admin.request('/api/admin/looks')).payload.looks.find((row) => row.slug === 'chiara')?.look?.wear.hair.id;
  await c.eval(`(() => {
    const row = [...document.querySelectorAll('.ac-row')].find((r) => r.querySelector('b')?.textContent.trim() === 'chiara');
    [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Edit').click();
    return true;
  })()`);
  await c.wait("document.querySelector('.editor .part')", 30000, 'admin editor');
  await sleep(1500);
  await editHairAndSave(c, { partIndex: 4, swatchIndex: 3 });
  const chiaraAfter = (await admin.request('/api/admin/looks')).payload.looks.find((row) => row.slug === 'chiara');
  check("the admin edited Chiara's look (saved by admin)", chiaraAfter?.look?.wear.hair.id !== chiaraBefore && chiaraAfter?.updatedBy === 'admin', `${chiaraBefore} -> ${chiaraAfter?.look?.wear.hair.id}, by ${chiaraAfter?.updatedBy}`);
  await closeEditor(c);

  // admin resets Matteo
  await c.wait("document.querySelectorAll('.ac-row').length >= 2", 15000, 'rows after the editor closed');
  await c.eval(`(() => {
    const row = [...document.querySelectorAll('.ac-row')].find((r) => r.querySelector('b')?.textContent.trim() === 'matteo');
    [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Reset').click();
    return true;
  })()`);
  await sleep(300);
  await c.eval(`(() => {
    const row = [...document.querySelectorAll('.ac-row')].find((r) => r.querySelector('b')?.textContent.trim() === 'matteo');
    [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Yes, reset').click();
    return true;
  })()`);
  await c.wait("![...document.querySelectorAll('.ac-row b')].some((b) => b.textContent.trim() === 'matteo')", 15000, 'Matteo row gone');
  const afterReset = await matteo.request('/api/me/look');
  check("after the admin reset Matteo's own look has no override", afterReset.payload.override === null);

  // ---- 6. Add character opens the editor
  const d = await openPage(cdp, 'new-character', { width: 390, height: 844, mobile: true });
  pages.push(d);
  await d.go(`${BASE}/?editor=1`);
  await d.wait("document.querySelector('input[type=\"password\"]')", 30000, 'office code field');
  await d.eval(`(() => {
    const input = document.querySelector('input[type="password"]');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(input, ${JSON.stringify(OFFICE_CODE)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(200);
  await d.click('form button[type="submit"]');
  await d.wait("document.querySelector('.tile.add')", 30000, 'fighter select');
  await d.click('.tile.add');
  const newName = `E4 Tester ${Date.now() % 100000}`;
  await d.eval(`(() => {
    const input = document.querySelector('.act input[type="text"]');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(input, ${JSON.stringify(newName)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(200);
  await d.click('.act button.go');
  await d.wait("document.querySelector('.editor .part')", 40000, 'editor after Add character');
  const joined = await pageJson(d, '/api/me/look');
  check('"Add character" saved the suit look at once, before any edit (rev 1, written by the server)', joined.rev === 1 && joined.override?.wear?.outer?.id === 'suit-jacket', `rev ${joined.rev}, slug ${joined.slug}`);
  check('"Add character" opens the editor straight away', true);
  await d.wait("document.querySelector('.editor canvas')", 20000, 'preview canvas');
  await sleep(3000);
  await d.shot('editor-new-390');
  await d.eval("document.querySelector('.editor .work, .editor .panel')?.scrollIntoView({ block: 'start' }); true");
  const created = await editHairAndSave(d, { partIndex: 1, swatchIndex: 2, shot: 'editor-colours-390' });
  const myNew = await pageJson(d, '/api/me/look');
  check('a new character saves a first look (starter look is valid on the server)', !!myNew.override, `slug ${myNew.slug}, hair "${created.part}"`);
  check('the new character started from the suit look (jacket, tie, dress shoes kept after the hair edit)', myNew.override?.wear?.outer?.id === 'suit-jacket' && myNew.override?.wear?.['neck-a']?.id === 'tie-classic' && myNew.override?.wear?.shoes?.id === 'shoes-dress', JSON.stringify(Object.fromEntries(Object.entries(myNew.override?.wear ?? {}).map(([k, v]) => [k, v.id]))));
  await d.shot('editor-saved-390');

  // phone width of an existing person's editor, for the record
  await a.viewport(390, 844, true);
  await a.go(`${BASE}/?room3d=1&editor=1`);
  await a.wait("document.querySelector('button.who')", 30000, 'phone menu');
  await openEditorFromMenu(a);
  await a.shot('editor-390');

  // ---- 7. T20: the editor is on for everybody; ?editor=0 is the per-browser opt-out
  const e = await openPage(cdp, 'flag-off', { cookie: sessions.get('Andrea').cookieParts });
  pages.push(e);
  await e.go(`${BASE}/?room3d=1`);
  await showRoom(e, date);
  await e.click('button.who');
  let items = await e.eval("[...document.querySelectorAll('[role=\"menuitem\"]')].map((n) => n.textContent.trim())");
  check('default (no query): "Edit my character" is in the account menu', items.includes('Edit my character'), items.join(', '));
  await e.go(`${BASE}/?room3d=1&editor=0`);
  await showRoom(e, date);
  await e.click('button.who');
  items = await e.eval("[...document.querySelectorAll('[role=\"menuitem\"]')].map((n) => n.textContent.trim())");
  check('?editor=0: no "Edit my character" in the account menu', !items.includes('Edit my character'), items.join(', '));
  const roomRequests = e.requests.filter((r) => r.url.includes('/room3d/habbo/parts/') || r.url.includes('characters.json') || r.url.endsWith('/api/looks')).length;
  check('?editor=0: the room still draws people from looks (parts, characters.json, /api/looks loaded)', roomRequests > 0, `${roomRequests} requests`);
  await e.go(`${BASE}/admin`);
  await e.eval(`fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: ${JSON.stringify(ADMIN_CODE)} }) }).then((r) => r.status)`);
  await e.go(`${BASE}/admin`);
  await e.wait("document.querySelector('#admin-people-title')", 30000, 'admin page');
  check('?editor=0 stays remembered: no Character looks section in the admin page', await e.eval("!document.querySelector('#admin-looks-title')"));
  await e.go(`${BASE}/admin?editor=1`);
  await e.wait("document.querySelector('#admin-people-title')", 30000, 'admin page');
  await e.wait("document.querySelector('#admin-looks-title')", 30000, 'admin looks section after ?editor=1');
  check('?editor=1 brings the admin Character looks section back', true);

  // ---- 8. errors
  for (const page of pages) {
    const real = page.errors.filter((line) => !/favicon|manifest/i.test(line));
    check(`no page exception or console error in the ${page.label} context`, real.length === 0, real.slice(0, 2).join(' | '));
  }
}

try {
  await main();
} catch (error) {
  check(`run completed (${error instanceof Error ? error.message : String(error)})`, false);
  for (const page of pages) {
    try {
      await page.shot(`fail-${page.label}`);
      const text = await page.eval("document.body.innerText.slice(0, 300)");
      console.log(`      [${page.label}] page text: ${JSON.stringify(text)}`);
      console.log(`      [${page.label}] errors: ${JSON.stringify(page.errors.slice(0, 3))}`);
    } catch {
      // the page may be gone
    }
  }
} finally {
  stopAll();
}
const failed = results.filter((entry) => !entry.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exit(failed.length === 0 ? 0 : 1);
