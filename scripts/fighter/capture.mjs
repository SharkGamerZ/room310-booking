// Screenshots of the "choose your fighter" sign-in, the add-character flow, the colour
// picker, sign-out and the admin characters list. Needs wrangler dev on PORT (local DB, run
// `npx vite build` first) and headless Thorium (WebGL, software).
//
//   PORT=8799 node scripts/fighter/capture.mjs            -> design-shots/fighter/*.png
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { delay, launchChrome, newPage } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'design-shots/fighter');
const PORT = process.env.PORT ?? '8799';
const BASE = `http://127.0.0.1:${PORT}`;
const CODE = process.env.OFFICE_CODE ?? 'room310';
const ADMIN = process.env.ADMIN_CODE ?? 'admin310';

async function api(cookie, method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, cookie: (res.headers.get('set-cookie') ?? '').split(';')[0], json: await res.json().catch(() => null) };
}

async function seed() {
  const cookies = {};
  for (const name of ['Matteo', 'Elia', 'Chiara', 'Andrea', 'Marco', 'Saverio', 'Lorenzo', 'Taha', 'Vladimiro', 'Francesco']) {
    const r = await api(null, 'POST', '/api/join', { code: CODE, name, confirm: true });
    cookies[name] = r.cookie;
  }
  // Somebody added in the app: default look (the Silvio figure).
  cookies.Gigi = (await api(null, 'POST', '/api/join', { code: CODE, name: 'Gigi', create: true })).cookie || (await api(null, 'POST', '/api/join', { code: CODE, name: 'Gigi', confirm: true })).cookie;
  const me = (await api(cookies.Elia, 'GET', '/api/me')).json;
  const monday = me.weeks[0];
  const add = (d, n) => {
    const x = new Date(`${d}T00:00:00Z`);
    x.setUTCDate(x.getUTCDate() + n);
    return x.toISOString().slice(0, 10);
  };
  const days = [0, 1, 2, 3, 4].map((i) => add(monday, i)).filter((d) => d >= me.today);
  const day = days[0] ?? me.weeks[1];
  // Hours already past are refused: start from the current hour on the first day.
  const from = day === me.today ? Math.max(7, Math.min(me.nowHour, 17)) : 7;
  const book = (who, seat, a, b) => api(cookies[who], 'POST', '/api/bookings', { date: day, seat, startHour: Math.max(a, from), endHour: Math.max(b, from + 1) });
  await book('Elia', 6, 8, 19);
  await book('Matteo', 2, 8, 19);
  await book('Chiara', 3, 9, 19);
  await book('Andrea', 7, 8, 19);
  await book('Marco', 9, 10, 19);
  await book('Gigi', 8, 8, 19);
  return day;
}

const sizes = [
  { name: 'phone', width: 390, height: 844, scale: 2, mobile: true },
  { name: 'desktop', width: 1280, height: 800, scale: 1, mobile: false }
];

async function click(page, selectorJs) {
  await page.evaluate(`(() => { const el = ${selectorJs}; if (!el) throw new Error('missing element: ' + ${JSON.stringify(selectorJs)}); el.click(); })()`);
}
async function typeInto(page, cdp, selector, text) {
  await page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.focus(); el.select?.(); })()`);
  await cdp.send('Input.insertText', { text }, page.sessionId);
}
const byText = (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((b) => b.textContent.includes(${JSON.stringify(text)}))`;

async function main() {
  await mkdir(OUT, { recursive: true });
  await seed();
  const chrome = await launchChrome({ debugPort: 9533, profile: path.join(OUT, '.profile') });
  try {
    for (const size of sizes) {
      for (const scheme of ['light', 'dark']) {
        const tag = `${size.name}-${scheme}`;
        const page = await newPage(chrome.cdp, size);
        await page.setColorScheme(scheme);
        const shot = async (name, wait = 500) => {
          await delay(wait);
          await writeFile(path.join(OUT, `${tag}-${name}.png`), await page.screenshot());
          console.log('wrote', `${tag}-${name}`);
        };
        await page.goto(BASE + '/');
        await page.waitFor(`document.querySelector('input[type=password]')`);
        await shot('01-office-code');

        await typeInto(page, chrome.cdp, 'input[type=password]', CODE);
        await click(page, `document.querySelector('form button[type=submit]')`);
        await page.waitFor(`document.querySelector('.fs .tile')`);
        await page.waitFor(`[...document.querySelectorAll('.tile img')].every((i) => i.complete && i.naturalWidth > 0)`);
        await shot('02-choose-fighter');

        await click(page, byText('.tile', 'Elia'));
        await page.waitFor(`document.querySelector('.stage canvas.on')`, 90000);
        await shot('03-fighter-turning-a', 900);
        await shot('03-fighter-turning-b', 2200);

        await click(page, byText('.tile', 'Add character'));
        await page.waitFor(`document.querySelector('.stage canvas.on')`, 90000);
        await typeInto(page, chrome.cdp, '.act input[type=text]', 'Silvio');
        await shot('04-add-character', 1200);

        await click(page, byText('.tile', 'Elia'));
        await delay(600);
        await click(page, `document.querySelector('.act .go')`);
        await page.waitFor(`document.querySelector('.acct')`, 30000);
        await delay(1500);
        await shot('05-signed-in');

        // You tab: colour picker.
        if (size.mobile) {
          await click(page, `document.querySelector('.wkbtn')`);
          await delay(700);
        }
        await click(page, `document.querySelector('[id=wt-you], [id=dt-you]')`);
        await page.waitFor(`document.querySelector('.cp')`);
        await shot('06-colour-picker', 900);
        await click(page, `document.querySelector('.cp .sw[aria-label="Sky"]')`);
        await delay(800);
        await shot('07-colour-picked', 600);

        await click(page, `document.querySelector('[id=wt-week], [id=dt-week]')`);
        if (size.mobile) {
          await page.evaluate(`document.querySelector('.scrim')?.click()`);
          await delay(500);
        }
        await shot('08-plan-with-own-colour', 900);

        // Sign out: this device only, back to the fighter screen.
        await click(page, `document.querySelector('.acct .who')`);
        await delay(300);
        await click(page, byText('.acct [role=menuitem]', 'Sign out'));
        await delay(300);
        await shot('09-sign-out-confirm', 100);
        await click(page, `document.querySelector('.acct .go')`);
        await page.waitFor(`document.querySelector('.fs .tile.sel')`, 30000);
        await shot('10-after-sign-out', 900);
        await page.close();
      }
    }
    // Admin characters list (desktop, light).
    const page = await newPage(chrome.cdp, sizes[1]);
    await page.setColorScheme('light');
    await page.goto(BASE + '/admin');
    await page.waitFor(`document.querySelector('input[type=password]')`);
    await typeInto(page, chrome.cdp, 'input[type=password]', ADMIN);
    await click(page, `document.querySelector('form button[type=submit]')`);
    await page.waitFor(`document.querySelector('.person-list')`);
    await delay(800);
    await writeFile(path.join(OUT, 'desktop-light-11-admin-characters.png'), await page.screenshot());
    console.log('wrote admin');
    await page.close();
  } finally {
    await chrome.close();
  }
}

await main();
