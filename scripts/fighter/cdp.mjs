// Small headless Thorium + Chrome DevTools Protocol helper shared by the fighter scripts.
// WebGL needs --enable-unsafe-swiftshader (software rendering) in this environment.
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';

export const CHROME = process.env.CHROME_BIN ?? '/opt/thorium-browser-avx2/thorium';
export const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class CDP {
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

/** Starts headless Thorium on `debugPort` and returns { cdp, close }. */
export async function launchChrome({ debugPort, profile, width = 1400, height = 1000 }) {
  await rm(profile, { recursive: true, force: true });
  let log = '';
  const child = spawn(
    CHROME,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--password-store=basic',
      '--use-mock-keychain',
      '--enable-unsafe-swiftshader',
      '--hide-scrollbars',
      `--window-size=${width},${height}`,
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${profile}`,
      'about:blank'
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
  child.stderr.on('data', (data) => {
    log += data;
    if (log.length > 20000) log = log.slice(-20000);
  });
  let version;
  for (let i = 0; i < 150; i += 1) {
    try {
      version = await fetch(`http://127.0.0.1:${debugPort}/json/version`).then((r) => r.json());
      break;
    } catch {
      await delay(100);
    }
  }
  if (!version) {
    child.kill('SIGTERM');
    throw new Error(`chrome did not start\n${log}`);
  }
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const cdp = new CDP(ws);
  return {
    cdp,
    async close() {
      try {
        ws.close();
      } catch {
        // already closed
      }
      child.kill('SIGTERM');
      for (let i = 0; i < 40 && child.exitCode === null; i += 1) await delay(50);
      if (child.exitCode === null) child.kill('SIGKILL');
      await rm(profile, { recursive: true, force: true }).catch(() => {});
    }
  };
}

/** A fresh browser context and page: returns a session helper bound to it. */
export async function newPage(cdp, { width, height, scale = 1, mobile = false }) {
  const { browserContextId } = await cdp.send('Target.createBrowserContext');
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  await cdp.send('Page.enable', {}, sessionId);
  await cdp.send('Runtime.enable', {}, sessionId);
  cdp.on((message) => {
    if (message.sessionId !== sessionId) return;
    if (message.method === 'Runtime.exceptionThrown') {
      console.error('PAGE EXCEPTION', JSON.stringify(message.params.exceptionDetails).slice(0, 400));
    }
  });
  await cdp.send(
    'Emulation.setDeviceMetricsOverride',
    { width, height, deviceScaleFactor: scale, mobile },
    sessionId
  );
  const page = {
    sessionId,
    async evaluate(expression) {
      const result = await cdp.send(
        'Runtime.evaluate',
        { expression, awaitPromise: true, returnByValue: true },
        sessionId
      );
      if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 500));
      return result.result?.value;
    },
    async waitFor(expression, timeout = 60000) {
      const started = Date.now();
      while (Date.now() - started < timeout) {
        try {
          if (await page.evaluate(`Boolean(${expression})`)) return;
        } catch {
          // the context disappears while a navigation commits
        }
        await delay(120);
      }
      throw new Error(`timeout waiting for ${expression}`);
    },
    goto(url) {
      return cdp.send('Page.navigate', { url }, sessionId);
    },
    async screenshot(clip) {
      const { data } = await cdp.send(
        'Page.captureScreenshot',
        { format: 'png', fromSurface: true, captureBeyondViewport: false, ...(clip ? { clip: { ...clip, scale: 1 } } : {}) },
        sessionId
      );
      return Buffer.from(data, 'base64');
    },
    async setColorScheme(scheme) {
      await cdp.send(
        'Emulation.setEmulatedMedia',
        { features: [{ name: 'prefers-color-scheme', value: scheme }] },
        sessionId
      );
    },
    async close() {
      await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
      await cdp.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
    }
  };
  return page;
}
