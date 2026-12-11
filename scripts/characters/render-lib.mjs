/**
 * Shared plumbing of scripts/characters/render-sheet.mjs: find a browser, start
 * vite in this process, drive the browser over the DevTools protocol.
 *
 * The capture stack is the one scripts/characters/baseline.mjs uses (headless
 * Chrome family with the software rasteriser), so a sheet rendered here and the
 * pixel-diff baseline come from the same pipeline.
 */

import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Error with a message that is safe to print on its own (no stack). */
export class UserError extends Error {
  /** @param {string} message @param {number} [code] process exit code (2 = bad usage or file not found) */
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

export const PLAYWRIGHT_HINT = 'Install one with:  npx playwright install chromium';

function onPath(names) {
  const found = [];
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const file = path.join(dir, process.platform === 'win32' ? `${name}.exe` : name);
      if (existsSync(file)) found.push(file);
    }
  }
  return found;
}

function playwrightBrowsers() {
  const cache =
    process.env.PLAYWRIGHT_BROWSERS_PATH ??
    (process.platform === 'darwin'
      ? path.join(os.homedir(), 'Library/Caches/ms-playwright')
      : process.platform === 'win32'
        ? path.join(process.env.LOCALAPPDATA ?? os.homedir(), 'ms-playwright')
        : path.join(os.homedir(), '.cache/ms-playwright'));
  if (!existsSync(cache)) return [];
  const found = [];
  for (const entry of readdirSync(cache).sort().reverse()) {
    if (!entry.startsWith('chromium')) continue;
    for (const rel of [
      'chrome-linux/chrome',
      'chrome-linux/headless_shell',
      'chrome-linux64/chrome',
      'chrome-headless-shell-linux64/chrome-headless-shell',
      'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
      'chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium',
      'chrome-win/chrome.exe'
    ]) {
      found.push(path.join(cache, entry, rel));
    }
  }
  return found;
}

/** The first Chrome-family executable found, or null. CHROME_BIN wins when it is set. */
export function findBrowser() {
  if (process.env.CHROME_BIN) {
    if (!existsSync(process.env.CHROME_BIN)) {
      throw new UserError(`CHROME_BIN is set to ${process.env.CHROME_BIN}, which does not exist.`);
    }
    return process.env.CHROME_BIN;
  }
  const candidates = [
    '/opt/thorium-browser-avx2/thorium',
    ...onPath(['thorium-browser', 'thorium', 'chromium', 'chromium-browser', 'google-chrome-stable', 'google-chrome', 'chrome']),
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ...playwrightBrowsers()
  ];
  return candidates.find((file) => existsSync(file)) ?? null;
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

/**
 * Start vite in this process (no wrangler, no extra terminal). Returns
 * { server, base, close }. File watching and HMR are off: nothing edits while it runs.
 */
export async function startVite(preferredPort = 5241) {
  let createServer;
  try {
    ({ createServer } = await import('vite'));
  } catch {
    throw new UserError('vite is not installed. Run "npm install" first.');
  }
  const server = await createServer({
    root: ROOT,
    logLevel: 'error',
    clearScreen: false,
    server: { host: '127.0.0.1', port: preferredPort, strictPort: false, hmr: false, watch: null, open: false }
  });
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === 'string') {
    await server.close();
    throw new Error('vite did not report a port');
  }
  return { server, base: `http://127.0.0.1:${address.port}`, close: () => server.close() };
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

/**
 * Launch the browser headless and attach to one blank tab.
 * Returns { evaluate, goto, close }.
 */
export async function launchBrowser(executable, scratch) {
  if (typeof WebSocket === 'undefined') {
    throw new UserError(
      `Rendering needs Node 22 or newer (this is ${process.version}); validation alone works on any supported Node.`
    );
  }
  await mkdir(scratch, { recursive: true });
  const profile = path.join(scratch, `profile-${process.pid}-${Date.now()}`);
  const debugPort = 20000 + Math.floor(Math.random() * 20000);
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--password-store=basic',
    '--use-mock-keychain',
    '--enable-unsafe-swiftshader',
    '--hide-scrollbars',
    '--window-size=1400,1000',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    'about:blank'
  ];
  // Same priority as the other capture scripts; nice is not on every system.
  const niceBin = process.platform === 'win32' ? null : onPath(['nice'])[0];
  const child = niceBin
    ? spawn(niceBin, ['-n', '19', executable, ...args], { stdio: ['ignore', 'ignore', 'pipe'] })
    : spawn(executable, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let log = '';
  child.stderr.on('data', (data) => {
    log = (log + data).slice(-20000);
  });
  child.on('error', () => undefined);

  const close = async () => {
    await stopChild(child);
    try {
      await rm(profile, { recursive: true, force: true });
    } catch {
      // The browser may hold the profile a moment longer; the next run uses a new folder.
    }
  };

  try {
    let version;
    for (let i = 0; i < 200 && !version; i += 1) {
      if (child.exitCode !== null) break;
      try {
        version = await fetch(`http://127.0.0.1:${debugPort}/json/version`).then((r) => r.json());
      } catch {
        await delay(100);
      }
    }
    if (!version) {
      throw new UserError(`The browser ${executable} did not start.\n${log.trim()}`);
    }
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    const cdp = new CDP(ws);
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const pageErrors = [];
    cdp.on((message) => {
      if (message.sessionId !== sessionId) return;
      if (message.method === 'Runtime.exceptionThrown') {
        const detail = message.params.exceptionDetails;
        pageErrors.push(detail.exception?.description ?? detail.text);
      }
    });
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false },
      sessionId
    );

    const evaluate = async (expression) => {
      const result = await cdp.send(
        'Runtime.evaluate',
        { expression, awaitPromise: true, returnByValue: true },
        sessionId
      );
      if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
      return result.result?.value;
    };

    return {
      pageErrors,
      evaluate,
      /** Open a URL and wait until the page sets __sheetReady or __sheetError (or the timeout passes). */
      async goto(url, timeout = 180000) {
        // A unique run id tells the new document from the old one, which may still hold a stale flag.
        const run = `${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
        await cdp.send('Page.navigate', { url: `${url}&run=${run}` }, sessionId);
        const started = Date.now();
        while (Date.now() - started < timeout) {
          try {
            const state = await evaluate(
              `new URLSearchParams(location.search).get('run') === ${JSON.stringify(run)} ? (window.__sheetReady === true ? 'ready' : window.__sheetError ? 'error' : 'wait') : 'wait'`
            );
            if (state === 'ready' || state === 'error') return state;
          } catch {
            // The execution context disappears while a navigation commits.
          }
          if (child.exitCode !== null) throw new UserError(`The browser exited early.\n${log.trim()}`);
          await delay(150);
        }
        throw new UserError(`Timed out after ${Math.round(timeout / 1000)} s waiting for the page.`);
      },
      close: async () => {
        try {
          ws.close();
        } catch {
          // already closed
        }
        await close();
      }
    };
  } catch (error) {
    await close();
    throw error;
  }
}
