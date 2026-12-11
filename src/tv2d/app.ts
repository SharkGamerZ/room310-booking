/**
 * The /tv2d page controller: pair once with the display code, poll /api/tv/pi like the Pi client
 * (15 s by day, 15 min at night), and drive the Director and the Canvas scene.
 *
 * The page runs requestAnimationFrame only while something on screen animates; otherwise it sleeps on
 * a timer until the next change (the next minute of the clock, the next poll, the next visit).
 */

import { OfficeClock, parseAtOverride } from './clock';
import { Director } from './director';
import { loadArt } from './art';
import { Scene } from './render';
import { NIGHT_POLL_SECONDS, POLL_SECONDS, phaseAt, type PiPayload } from './schedule';

export type Stage = 'boot' | 'pair' | 'run';

export interface Tv2dOptions {
  onStage: (stage: Stage) => void;
}

export interface Tv2dHandle {
  destroy: () => void;
  retry: () => void;
  refresh: () => void;
}

export function startTv2d(canvas: HTMLCanvasElement, options: Tv2dOptions): Tv2dHandle {
  let destroyed = false;
  let scene: Scene | null = null;
  let director: Director | null = null;
  let lastPayload: PiPayload | null = null;
  let stage: Stage = 'boot';
  let failures = 0;
  let fetching = false;
  let lastNeedFetch = 0;
  let pollTimer = 0;
  let artTimer = 0;
  let frameTimer = 0;
  let rafId = 0;

  const clock = new OfficeClock(() => performance.now());
  const pinned = parseAtOverride(new URLSearchParams(window.location.search).get('at'));
  if (pinned) clock.pinTo(pinned.date, pinned.seconds);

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
    window.cancelAnimationFrame(rafId);
    pollTimer = artTimer = frameTimer = rafId = 0;
  }

  function wake(): void {
    window.clearTimeout(frameTimer);
    window.cancelAnimationFrame(rafId);
    frameTimer = rafId = 0;
    loop();
  }

  function pollDelay(payload: PiPayload): number {
    const phase = phaseAt(payload, payload.date, Math.trunc(payload.seconds / 3600));
    return (phase === 'open' ? POLL_SECONDS : NIGHT_POLL_SECONDS) * 1000;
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
        setStage('pair');
        return;
      }
      if (!response.ok) throw new Error(`tv/pi ${response.status}`);
      const payload = (await response.json()) as PiPayload;
      failures = 0;
      lastPayload = payload;
      director?.setPayload(payload);
      director?.setOffline(false);
      setStage('run');
      schedulePoll(payload);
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
    window.cancelAnimationFrame(rafId);
    frameTimer = rafId = 0;
    if (!director) {
      frameTimer = window.setTimeout(loop, 100);
      return;
    }
    director.tick();
    if (director.animating()) {
      rafId = window.requestAnimationFrame(loop);
    } else {
      frameTimer = window.setTimeout(loop, Math.max(50, director.nextDue() * 1000));
    }
  }

  async function loadScene(): Promise<void> {
    if (destroyed) return;
    setStage('boot');
    try {
      const art = await loadArt();
      if (destroyed) return;
      sizeCanvas();
      scene = new Scene(art, canvas);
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
      if (lastPayload) director.setPayload(lastPayload);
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
      clearTimers();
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
