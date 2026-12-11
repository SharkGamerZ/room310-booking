// Screenshots of the Stats tab (phone sheet and desktop card, light and dark) against a running
// `wrangler dev` with a seeded local database (scripts/stats/seed.py). Needs headless Thorium.
//
//   PORT=8812 TAG=full OUT=design-shots/round-1211/W6 node scripts/stats/capture.mjs
//
// TAG names the scenario in the file names (sparse = like the live data, full = two busy months).
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { delay, launchChrome, newPage } from '../fighter/cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.resolve(ROOT, process.env.OUT ?? 'design-shots/round-1211/W6');
const PORT = process.env.PORT ?? '8812';
const TAG = process.env.TAG ?? 'full';
const BASE = `http://127.0.0.1:${PORT}`;
const CODE = process.env.OFFICE_CODE ?? 'room310';
const WHO = process.env.WHO ?? 'Matteo';

async function signIn() {
  const res = await fetch(`${BASE}/api/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: CODE, name: WHO, confirm: true })
  });
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
  const [name, ...rest] = cookie.split('=');
  if (!name) throw new Error(`sign-in failed: ${res.status}`);
  return { name, value: rest.join('=') };
}

const sizes = [
  { name: 'phone', width: 390, height: 844, scale: 2, mobile: true, tab: '#wt-stats', scroller: '.ws-scroll' },
  { name: 'desktop', width: 1280, height: 900, scale: 1, mobile: false, tab: '#dt-stats', scroller: '.info-body' },
  { name: 'desktop-tall', width: 1280, height: 1500, scale: 1, mobile: false, tab: '#dt-stats', scroller: '.info-body' }
];

async function main() {
  await mkdir(OUT, { recursive: true });
  const cookie = await signIn();
  const chrome = await launchChrome({ debugPort: 9544, profile: path.join(OUT, '.profile') });
  try {
    for (const size of sizes) {
      for (const scheme of ['light', 'dark']) {
        const tag = `${TAG}-${size.name}-${scheme}`;
        const page = await newPage(chrome.cdp, size);
        await page.setColorScheme(scheme);
        await chrome.cdp.send('Network.setCookie', { ...cookie, url: BASE, httpOnly: true }, page.sessionId);
        await page.goto(`${BASE}/`);
        await page.waitFor(`document.querySelector('.acct')`, 60000);
        await delay(1200);
        if (size.mobile) {
          await page.evaluate(`document.querySelector('.wkbtn').click()`);
          await delay(700);
        }
        await page.evaluate(`document.querySelector('${size.tab}').click()`);
        await page.waitFor(`document.querySelector('.stats .sc') && !document.querySelector('.stats .skeleton')`, 30000);
        await delay(600);
        const shoot = async (name) => {
          await writeFile(path.join(OUT, `${tag}-${name}.png`), await page.screenshot());
          console.log('wrote', `${tag}-${name}`);
        };
        await shoot('1');
        // scroll the tab body in steps of 85% of its height until the bottom
        for (let step = 2; step <= 7; step += 1) {
          const moved = await page.evaluate(`(() => {
            const el = document.querySelector('${size.scroller}');
            const before = el.scrollTop;
            el.scrollTop += Math.round(el.clientHeight * 0.85);
            return el.scrollTop - before;
          })()`);
          if (moved <= 0) break;
          await delay(250);
          await shoot(String(step));
        }
        await page.close();
      }
    }
  } finally {
    await chrome.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
