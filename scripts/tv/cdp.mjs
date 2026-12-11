// Small Chrome DevTools Protocol helpers shared by capture.mjs and measure.mjs.
import { spawn } from 'node:child_process';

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

export function cookieOf(response, name) {
  const line = response.headers.getSetCookie().find((entry) => entry.startsWith(`${name}=`));
  if (!line) throw new Error(`no ${name} cookie`);
  return line.split(';')[0].split('=')[1];
}

/** Sets a display code as admin, pairs with it, returns the display token. */
export async function pairDisplay(base, adminCode) {
  const login = await fetch(`${base}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: adminCode })
  });
  if (!login.ok) throw new Error(`admin login ${login.status}`);
  const admin = cookieOf(login, 'room310_admin');
  const set = await fetch(`${base}/api/admin/display`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: `room310_admin=${admin}` },
    body: JSON.stringify({ code: 'tvdemo01' })
  });
  if (!set.ok) throw new Error(`set display code ${set.status}`);
  const paired = await fetch(`${base}/api/tv/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: 'tvdemo01' })
  });
  if (!paired.ok) throw new Error(`pair ${paired.status}`);
  return cookieOf(paired, 'room310_display');
}

/** Starts headless Thorium (SwiftShader GL) and connects; returns { cdp, close }. */
export async function startChrome({ chrome, port, profile }) {
  const child = spawn(
    chrome,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--password-store=basic',
      '--use-mock-keychain',
      '--enable-unsafe-swiftshader',
      '--force-device-scale-factor=1',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      'about:blank'
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
  child.stderr.on('data', () => undefined);
  let version;
  for (let i = 0; i < 100; i += 1) {
    try {
      version = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json());
      break;
    } catch {
      await delay(100);
    }
  }
  if (!version) {
    child.kill('SIGTERM');
    throw new Error('chrome did not start');
  }
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  return {
    cdp: new CDP(ws),
    async close() {
      ws.close();
      child.kill('SIGTERM');
      await delay(300);
    }
  };
}
