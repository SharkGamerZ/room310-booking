/**
 * The /tv2d page controller: pair once with the display code, poll /api/tv/pi like the Pi client
 * (15 s by day, 15 min at night), and drive the Director and the Canvas scene.
 *
 * The page sleeps on a timer until the next change (the next walker or idle frame, the next minute of the
 * clock, the next poll, the next visit). It never runs a requestAnimationFrame loop.
 */

import { OfficeClock, parseAtOverride } from './clock';
import { Director } from './director';
import { decodeImage, loadArt } from './art';
import { SkinBook } from './skin-book';
import { BakeBook } from './bake-book';
import { BoardSync, fetchBoardPicture, boardGeometry, pixelateBoard } from './board';
import { Scene } from './render';
import { BUILD_SHA } from '../lib/build-info';
import { BuildWatch, isTyping } from './reload';
import { NIGHT_POLL_SECONDS, POLL_SECONDS, dimmedAt, phaseAt, type PiPayload } from './schedule';

export type Stage = 'boot' | 'pair' | 'run';

export interface Tv2dOptions {
  onStage: (stage: Stage) => void;
}

export interface Tv2dHandle {
  destroy: () => void;
  retry: () => void;
  refresh: () => void;
}

function safeSessionStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function startTv2d(canvas: HTMLCanvasElement, options: Tv2dOptions): Tv2dHandle {
  let destroyed = false;
  let scene: Scene | null = null;
  let director: Director | null = null;
  let board: BoardSync<ImageBitmap | HTMLImageElement, HTMLCanvasElement> | null = null;
  let lastPayload: PiPayload | null = null;
  let skins: SkinBook | null = null;
  let bakes: BakeBook | null = null;
  let stage: Stage = 'boot';
  let failures = 0;
  let fetching = false;
  let lastNeedFetch = 0;
  let pollTimer = 0;
  let artTimer = 0;
  let frameTimer = 0;

  // After a deploy the poll reports a new build: reload once (see reload.ts for the guards).
  const buildWatch = new BuildWatch({
    own: BUILD_SHA,
    storage: safeSessionStorage(),
    now: () => Date.now(),
    random: Math.random,
    reload: () => window.location.reload(),
    isTyping: () => isTyping(document, stage === 'pair'),
    setTimer: (fn, ms) => window.setTimeout(fn, ms),
    clearTimer: (id) => window.clearTimeout(id)
  });

  const clock = new OfficeClock(() => performance.now());
  const pinned = parseAtOverride(new URLSearchParams(window.location.search).get('at'));
  if (pinned) clock.pinTo(pinned.date, pinned.seconds);

  /** The payload as the screen draws it: baked sprites over repainted looks over the pre-rendered art. */
  function show(payload: PiPayload): PiPayload {
    let view = payload;
    if (skins) view = skins.view(view);
    if (bakes) view = bakes.view(view);
    return view;
  }

  /**
   * Paint the repaints and load the baked sprites this payload names (src/tv2d/skin-book.ts, bake-book.ts), then show
   * the payload again with them. The payload is shown at once with the pre-rendered art; a look that changed is painted
   * and its baked sprite is downloaded while the screen keeps drawing.
   */
  function prepareArt(payload: PiPayload): void {
    const again = (changed: boolean): void => {
      if (destroyed || !changed || lastPayload === null || !director) return;
      director.setPayload(show(lastPayload));
      wake();
    };
    if (skins) void skins.prepare(payload.skins).then(again);
    if (bakes) void bakes.prepare(BakeBook.named(payload)).then(again);
  }

  function setStage(next: Stage): void {
    stage = next;
    options.onStage(next);
  }

  function sizeCanvas(): void {
    canvas.width = Math.max(1, Math.round(window.innerWidth));
    canvas.height = Math.max(1, Math.round(window.innerHeight));
  }

  function clearTimers(): void {
    window.clearTimeout(pollTimer);
    window.clearTimeout(artTimer);
    window.clearTimeout(frameTimer);
    pollTimer = artTimer = frameTimer = 0;
  }

  function wake(): void {
    window.clearTimeout(frameTimer);
    frameTimer = 0;
    loop();
  }

  function pollDelay(payload: PiPayload): number {
    const [date, seconds] = clock.known ? clock.now() : [payload.date, payload.seconds];
    const phase = phaseAt(payload, date, Math.trunc(seconds / 3600));
    // The dimmed screen has nothing to refresh: poll rarely (the morning fetches by itself).
    const idle = phase !== 'open' || dimmedAt(payload, date, seconds);
    return (idle ? NIGHT_POLL_SECONDS : POLL_SECONDS) * 1000;
  }

  function schedulePoll(payload: PiPayload | null, retryMs = 0): void {
    window.clearTimeout(pollTimer);
    pollTimer = window.setTimeout(
      () => {
        pollTimer = 0;
        void fetchPayload();
      },
      retryMs > 0 ? retryMs : payload ? pollDelay(payload) : POLL_SECONDS * 1000
    );
  }

  async function fetchPayload(): Promise<void> {
    if (destroyed || fetching || stage === 'pair') return;
    fetching = true;
    window.clearTimeout(pollTimer);
    pollTimer = 0;
    try {
      const response = await fetch('/api/tv/pi', { credentials: 'same-origin', cache: 'no-store' });
      if (response.status === 401) {
        board?.update(null); // not paired any more: the drawing leaves the screen too
        setStage('pair');
        return;
      }
      if (!response.ok) throw new Error(`tv/pi ${response.status}`);
      const payload = (await response.json()) as PiPayload;
      failures = 0;
      lastPayload = payload;
      board?.update(payload.board);
      director?.setPayload(show(payload));
      prepareArt(payload);
      director?.setOffline(false);
      setStage('run');
      schedulePoll(payload);
      buildWatch.check(payload.build);
      wake();
    } catch {
      failures += 1;
      if (failures >= 2) director?.setOffline(true);
      schedulePoll(null, 60_000);
      if (stage === 'boot') setStage('run'); // the canvas shows "Connecting…" / the offline note
      wake();
    } finally {
      fetching = false;
    }
  }

  function loop(): void {
    if (destroyed) return;
    window.clearTimeout(frameTimer);
    frameTimer = 0;
    if (!director) {
      frameTimer = window.setTimeout(loop, 100);
      return;
    }
    director.tick();
    // Everything on screen moves at 12 fps at most (walkers) or 6 fps (idle, ambient): a timer at the next
    // due moment is enough. A requestAnimationFrame loop would wake the browser 60 times a second for
    // nothing, which on the kiosk (software rendering) cost a whole core.
    const wait = director.nextDue() * 1000;
    frameTimer = window.setTimeout(loop, director.animating() ? Math.max(16, wait) : Math.max(50, wait));
  }

  async function loadScene(): Promise<void> {
    if (destroyed) return;
    setStage('boot');
    try {
      const art = await loadArt();
      if (destroyed) return;
      sizeCanvas();
      scene = new Scene(art, canvas);
      const readyScene = scene;
      skins = new SkinBook(art, undefined, (file) => readyScene.forgetAtlas(file));
      bakes = new BakeBook(art, decodeImage, (file) => readyScene.forgetAtlas(file));
      const geometry = boardGeometry(art.layout);
      // The whiteboard of the site, drawn on the board in the room picture: one fetch per new version,
      // one redraw when it lands (no timer of its own, no popup).
      board = new BoardSync(
        fetchBoardPicture,
        (picture) => {
          const sprite = pixelateBoard(picture, geometry);
          if ('close' in picture) picture.close();
          return sprite;
        },
        (sprite) => {
          if (destroyed) return;
          readyScene.setBoard(sprite);
          director?.invalidateView();
          wake();
        }
      );
      director = new Director({
        clock,
        painter: scene,
        layout: art.layout,
        onNeedFetch: () => {
          const now = performance.now();
          if (now - lastNeedFetch < 5000) return;
          lastNeedFetch = now;
          void fetchPayload();
        }
      });
      if (lastPayload) {
        director.setPayload(show(lastPayload));
        prepareArt(lastPayload);
        board.update(lastPayload.board);
      }
      director.tick();
      wake();
      void fetchPayload();
    } catch {
      if (destroyed) return;
      setStage('boot');
      artTimer = window.setTimeout(() => void loadScene(), 30_000);
    }
  }

  function onResize(): void {
    if (!scene || !director) return;
    sizeCanvas();
    scene.resize(canvas.width, canvas.height);
    director.invalidateView();
    wake();
  }

  window.addEventListener('resize', onResize);
  sizeCanvas();

  const handle: Tv2dHandle = {
    destroy() {
      destroyed = true;
      board?.destroy();
      clearTimers();
      buildWatch.destroy();
      window.removeEventListener('resize', onResize);
    },
    retry() {
      if (destroyed) return;
      failures = 0;
      setStage('boot');
      void fetchPayload();
      if (!scene) void loadScene();
      wake();
    },
    refresh() {
      if (destroyed) return;
      void fetchPayload();
    }
  };

  void loadScene();
  return handle;
}
