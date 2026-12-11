<script lang="ts">
  /**
   * The live 3D stage of the character screen: the tapped fighter on a round platform in
   * their colour, turning slowly in the room's pixel-art style. The three.js chunk is loaded
   * the first time a fighter is shown (dynamic import), never by the main bundle. Drag to turn
   * by hand; with "reduce motion" it does not turn on its own. Without WebGL the small picture
   * is shown instead, so the screen always works.
   */
  import { onMount } from 'svelte';
  import { theme } from '../../lib/theme.svelte';
  import { portraitUrl, type FighterFigure } from '../../lib/fighter/keys';
  import type { Stage } from '../../lib/fighter/stage';

  let {
    figure,
    slot,
    label
  }: {
    /** What to draw, or null for the empty stage. */
    figure: FighterFigure | null;
    /** Colour slot of the person (platform and glow). */
    slot: number;
    /** Accessible name, e.g. "Elia, turning around". */
    label: string;
  } = $props();

  let box = $state<HTMLDivElement | null>(null);
  let canvas = $state<HTMLCanvasElement | null>(null);
  let stage: Stage | null = null;
  let failed = $state(false);
  let ready = $state(false);
  let loading = $state(false);
  let reduced = false;

  /** CSS colour text to 0xRRGGBB, through the browser's own parser. */
  function toNumber(value: string): number {
    const probe = document.createElement('span');
    probe.style.color = value;
    document.body.appendChild(probe);
    const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(probe).color);
    probe.remove();
    return match ? (Number(match[1]) << 16) | (Number(match[2]) << 8) | Number(match[3]) : 0xcccccc;
  }

  /** Mix a colour towards white: the light theme's person colours are deep, a platform in them reads as a black hole. */
  function lighten(color: number, amount: number): number {
    const mix = (shift: number) => Math.round(((color >> shift) & 255) * (1 - amount) + 255 * amount);
    return (mix(16) << 16) | (mix(8) << 8) | mix(0);
  }

  function colors(): { background: number; platform: number } {
    const rootStyle = getComputedStyle(document.documentElement);
    const dark = document.documentElement.dataset.theme === 'dark';
    const base = toNumber(rootStyle.getPropertyValue(`--pc${slot}`).trim() || '#2461DB');
    return {
      background: toNumber(rootStyle.getPropertyValue('--surface-2').trim() || '#F6F1EA'),
      platform: dark ? lighten(base, 0.1) : lighten(base, 0.5)
    };
  }

  async function ensureStage(): Promise<Stage | null> {
    if (stage) return stage;
    if (!canvas || !box || failed) return null;
    loading = true;
    try {
      const { createStage } = await import('../../lib/fighter/stage');
      if (!canvas || !box) return null;
      const { background, platform } = colors();
      stage = createStage({ canvas, background, platform, spin: !reduced });
      stage.resize(box.clientWidth, box.clientHeight);
      return stage;
    } catch {
      failed = true;
      return null;
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const observer = new ResizeObserver(() => stage?.resize(box?.clientWidth ?? 0, box?.clientHeight ?? 0));
    if (box) observer.observe(box);
    return () => {
      observer.disconnect();
      stage?.dispose();
      stage = null;
    };
  });

  // A new fighter on the stage.
  $effect(() => {
    const next = figure;
    if (next === null || next.kind === 'initials') {
      ready = false;
      return;
    }
    let live = true;
    void (async () => {
      const current = await ensureStage();
      if (!current || !live) return;
      try {
        await current.show(next);
        if (live) ready = true;
      } catch {
        if (live) failed = true;
      }
    })();
    return () => {
      live = false;
    };
  });

  // Platform follows the person's colour, the backdrop follows the theme.
  $effect(() => {
    void theme.scheme;
    void slot;
    if (!stage) return;
    const { background, platform } = colors();
    stage.setColors(background, platform);
  });

  let still = $derived(figure !== null && figure.kind !== 'initials' ? portraitUrl(figure) : null);
</script>

<div class="stage" bind:this={box} style:--glow={`var(--pc${slot})`} role="img" aria-label={label}>
  <canvas bind:this={canvas} class:on={ready && !failed} aria-hidden="true"></canvas>
  {#if figure === null}
    <p class="hint">Tap a fighter</p>
  {:else if (failed || !ready) && still}
    <!-- No WebGL, or the model is still loading: the small picture stands in. -->
    <img class="still" class:wait={loading && !failed} src={still} alt={failed ? label : ''} width="240" height="320" />
  {/if}
</div>

<style>
  .stage {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    border-radius: inherit;
    background: var(--surface-2);
    touch-action: pan-y;
    cursor: grab;
  }
  .stage::before {
    /* spotlight in the person's colour, over the flat canvas colour */
    content: '';
    position: absolute;
    inset: 0;
    background: radial-gradient(ellipse 70% 58% at 50% 72%, color-mix(in srgb, var(--glow) 24%, transparent), transparent 70%);
    pointer-events: none;
    z-index: 1;
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    opacity: 0;
  }
  canvas.on {
    opacity: 1;
  }
  .still {
    position: absolute;
    left: 50%;
    bottom: 0;
    height: 92%;
    width: auto;
    transform: translateX(-50%);
    image-rendering: pixelated;
    z-index: 2;
    pointer-events: none;
  }
  .still.wait {
    opacity: 0.85;
  }
  .hint {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    margin: 0;
    z-index: 2;
    font: 600 14px/20px var(--font-sans);
    color: var(--muted);
    letter-spacing: 0.02em;
  }
</style>
