/**
 * Dev page for scripts/fighter/portraits.mjs: draws one fighter on a magenta backdrop with
 * the same stage the sign-in screen uses (no platform, 3/4 view), so the capture script can
 * key the backdrop out and save a transparent picture.
 *
 *   /scripts/fighter/portrait.html?key=<lorenzo|...|silvio>&w=240&h=320&run=<id>
 */
import { figureFor } from '../../src/lib/fighter/keys';
import { createStage, PORTRAIT_ANGLE } from '../../src/lib/fighter/stage';

const BACKDROP = 0xff00ff;

async function main(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const key = params.get('key') ?? '';
  const width = Number(params.get('w') ?? 240);
  const height = Number(params.get('h') ?? 320);
  const canvas = document.getElementById('c') as HTMLCanvasElement;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  // 'silvio' is the picture of the new-character look (any non-roster name gives that figure).
  const figure = figureFor({ name: key });
  if (figure.kind === 'initials') throw new Error(`no figure for "${key}"`);
  const stage = createStage({ canvas, background: BACKDROP, platform: null, spin: false });
  stage.resize(width, height);
  await stage.show(figure);
  stage.still(PORTRAIT_ANGLE);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  stage.still(PORTRAIT_ANGLE);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  Object.assign(window, { __portraitReady: true });
}

main().catch((error) => {
  Object.assign(window, { __portraitError: String(error), __portraitReady: false });
  console.error(error);
});
