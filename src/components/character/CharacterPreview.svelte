<script lang="ts">
  /**
   * Live character preview (task E2).
   *
   * Loads the room's renderer and pixel pass with a dynamic import, so the
   * main bundle never sees three.js until this component is actually opened.
   * Look in, callbacks out; the turntable and the two toggles live here so the
   * editor and the dev page can drop the component in as is.
   */
  import { onMount, untrack } from 'svelte';
  import { devMode } from '../../lib/characters/dev-flag';
  import type {
    CharacterPreview as PreviewController,
    PreviewArtPixel,
    PreviewInfo,
    PreviewPose
  } from '../../lib/room3d/preview-mount';
  import type { Look } from '../../lib/characters/types';

  const dev = devMode();

  let {
    look,
    pose = 'seated',
    artPixel = 2,
    autoRotate = true,
    showControls = true,
    headScale,
    height = 'clamp(260px, 42vh, 460px)',
    class: className = '',
    onposechange,
    onartpixelchange,
    onautorotatechange,
    onready,
    onerror
  }: {
    look: Look;
    pose?: PreviewPose;
    artPixel?: PreviewArtPixel;
    /** Ignored when the user prefers reduced motion. */
    autoRotate?: boolean;
    showControls?: boolean;
    headScale?: number;
    /** CSS height of the canvas frame. */
    height?: string;
    class?: string;
    onposechange?: (pose: PreviewPose) => void;
    onartpixelchange?: (artPixel: PreviewArtPixel) => void;
    onautorotatechange?: (autoRotate: boolean) => void;
    onready?: (info: PreviewInfo) => void;
    onerror?: (message: string) => void;
  } = $props();

  let canvas = $state<HTMLCanvasElement | null>(null);
  let controller: PreviewController | null = null;
  let ready = $state(false);
  let failed = $state('');
  let pending = $state(0);
  let currentPose = $state<PreviewPose>(untrack(() => pose));
  let currentArtPixel = $state<PreviewArtPixel>(untrack(() => artPixel));
  let spin = $state(untrack(() => autoRotate));
  let reduced = $state(false);

  let lastLook: Look | null = null;

  const busy = $derived(!ready || pending > 0);
  const figureLabel = $derived(
    `Character preview: ${look.name}, ${currentPose === 'seated' ? 'seated' : 'standing'}`
  );

  function reportError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    failed = 'The 3D preview is not available in this browser. Colours and parts still work.';
    onerror?.(message);
  }

  async function run(task: () => Promise<void>): Promise<void> {
    pending += 1;
    try {
      await task();
    } catch (error) {
      reportError(error);
    } finally {
      pending -= 1;
    }
  }

  function notifyReady(): void {
    if (controller) {
      onready?.(controller.info);
    }
  }

  onMount(() => {
    let cancelled = false;
    const query =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    reduced = query?.matches ?? false;
    const onMotion = () => {
      reduced = query?.matches ?? false;
    };
    query?.addEventListener('change', onMotion);

    void (async () => {
      try {
        const module = await import('../../lib/room3d/preview-mount');
        if (cancelled || !canvas) {
          return;
        }
        const mountedLook = look;
        const mountedPose = currentPose;
        const mountedArtPixel = currentArtPixel;
        const instance = await module.mountCharacterPreview(canvas, {
          look: mountedLook,
          pose: mountedPose,
          artPixel: mountedArtPixel,
          autoRotate: spin && !module.prefersReducedMotion(),
          headScale,
          interactive: true
        });
        if (cancelled) {
          instance.dispose();
          return;
        }
        controller = instance;
        lastLook = mountedLook;
        if (look !== mountedLook) {
          lastLook = look;
          await instance.setLook(look);
        }
        if (currentPose !== mountedPose) {
          await instance.setPose(currentPose);
        }
        if (currentArtPixel !== mountedArtPixel) {
          instance.setArtPixel(currentArtPixel);
        }
        ready = true;
        notifyReady();
      } catch (error) {
        if (!cancelled) {
          reportError(error);
        }
      }
    })();

    return () => {
      cancelled = true;
      query?.removeEventListener('change', onMotion);
      controller?.dispose();
      controller = null;
    };
  });

  $effect(() => {
    const next = look;
    const instance = controller;
    if (!instance || next === lastLook) {
      return;
    }
    lastLook = next;
    void run(async () => {
      await instance.setLook(next);
      notifyReady();
    });
  });

  // Props may change from the parent (E1 undoes, E4 syncs a saved look); local
  // button presses must not bounce back through these effects.
  $effect(() => {
    const next = pose;
    untrack(() => {
      if (next !== currentPose) {
        currentPose = next;
        if (controller) {
          void run(async () => {
            await controller!.setPose(next);
            notifyReady();
          });
        }
      }
    });
  });

  $effect(() => {
    const next = artPixel;
    untrack(() => {
      if (next !== currentArtPixel) {
        currentArtPixel = next;
        controller?.setArtPixel(next);
      }
    });
  });

  $effect(() => {
    const next = autoRotate;
    untrack(() => {
      if (next !== spin) {
        spin = next;
        controller?.setAutoRotate(next && !reduced);
      }
    });
  });

  function choosePose(next: PreviewPose): void {
    if (next === currentPose) {
      return;
    }
    currentPose = next;
    onposechange?.(next);
    if (controller) {
      void run(async () => {
        await controller!.setPose(next);
        notifyReady();
      });
    }
  }

  function chooseArtPixel(next: PreviewArtPixel): void {
    if (next === currentArtPixel) {
      return;
    }
    currentArtPixel = next;
    onartpixelchange?.(next);
    controller?.setArtPixel(next);
  }

  function toggleSpin(): void {
    if (reduced) {
      return;
    }
    spin = !spin;
    onautorotatechange?.(spin);
    controller?.setAutoRotate(spin);
  }

  function turn(direction: -1 | 1): void {
    controller?.rotateBy(direction * 45);
  }
</script>

<div class="preview {className}" style:height>
  <div class="frame" class:busy aria-busy={busy}>
    <canvas bind:this={canvas} aria-hidden="true"></canvas>
    <p class="sr-only">{figureLabel}</p>
    {#if !ready && !failed}
      <p class="overlay">Loading preview…</p>
    {:else if failed}
      <p class="overlay error">{failed}</p>
    {/if}
    {#if ready && pending > 0}
      <p class="overlay subtle" role="status">Updating look…</p>
    {/if}
  </div>

  {#if showControls}
    <div class="controls">
      <div class="group" role="group" aria-label="Turn the character">
        <button type="button" class="ctl icon" aria-label="Turn left" title="Turn left" onclick={() => turn(-1)}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M11.5 5.5 7 10l4.5 4.5"></path>
          </svg>
        </button>
        <button type="button" class="ctl icon" aria-label="Turn right" title="Turn right" onclick={() => turn(1)}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M8.5 5.5 13 10l-4.5 4.5"></path>
          </svg>
        </button>
      </div>

      <div class="group segmented" role="group" aria-label="Pose">
        <button type="button" class:on={currentPose === 'seated'} aria-pressed={currentPose === 'seated'} onclick={() => choosePose('seated')}>
          Seated
        </button>
        <button type="button" class:on={currentPose === 'stand'} aria-pressed={currentPose === 'stand'} onclick={() => choosePose('stand')}>
          Standing
        </button>
      </div>

      {#if dev}
      <div class="group segmented" role="group" aria-label="Art pixel size">
        <button type="button" class:on={currentArtPixel === 2} aria-pressed={currentArtPixel === 2} onclick={() => chooseArtPixel(2)}>
          2 px
        </button>
        <button type="button" class:on={currentArtPixel === 3} aria-pressed={currentArtPixel === 3} onclick={() => chooseArtPixel(3)}>
          3 px
        </button>
      </div>
      {/if}

      {#if !reduced}
        <button type="button" class="ctl spin" class:on={spin} aria-pressed={spin} onclick={toggleSpin}>
          Auto-rotate
        </button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .preview {
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    gap: 8px;
    min-height: 0;
    color: var(--ink);
  }

  .frame {
    position: relative;
    min-height: 220px;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 12px;
    background:
      linear-gradient(180deg, var(--surface-2), var(--surface));
  }

  .frame.busy canvas {
    opacity: 0.82;
  }

  canvas {
    display: block;
    width: 100%;
    height: 100%;
    image-rendering: pixelated;
    cursor: grab;
    touch-action: pan-y;
  }

  canvas:active {
    cursor: grabbing;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
    border: 0;
  }

  .overlay {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    margin: 0;
    padding: 16px;
    text-align: center;
    font-size: 13px;
    color: var(--muted);
    background: color-mix(in srgb, var(--surface) 82%, transparent);
  }

  .overlay.subtle {
    inset: auto 8px 8px auto;
    display: block;
    padding: 4px 8px;
    border-radius: 8px;
    font-size: 12px;
    background: var(--surface);
    border: 1px solid var(--line);
  }

  .overlay.error {
    color: var(--ink);
  }

  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .group {
    display: inline-flex;
    gap: 4px;
  }

  .ctl,
  .segmented button {
    min-height: 44px;
    min-width: 44px;
    padding: 0 12px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }

  .ctl:hover,
  .segmented button:hover {
    border-color: var(--accent);
    background: var(--accent-soft);
  }

  .ctl.icon {
    display: grid;
    place-items: center;
    padding: 0;
  }

  .ctl svg {
    width: 20px;
    height: 20px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .segmented {
    border-radius: 10px;
  }

  .segmented button {
    border-radius: 0;
  }

  .segmented button:first-child {
    border-radius: 10px 0 0 10px;
  }

  .segmented button:last-child {
    border-radius: 0 10px 10px 0;
    margin-left: -5px;
  }

  .segmented button.on,
  .ctl.on {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent-soft-ink);
  }

  button:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }

  @media (max-width: 420px) {
    .controls {
      gap: 5px;
    }

    .ctl,
    .segmented button {
      padding: 0 9px;
      font-size: 12px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .frame,
    canvas {
      transition: none;
    }
  }
</style>
