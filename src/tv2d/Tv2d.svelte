<script lang="ts">
  /**
   * /tv2d: the office display drawn with a plain Canvas 2D (no WebGL), for a kiosk on software
   * rendering. Same pairing as /tv; the art and layout are the tv-pi files.
   */
  import { onMount } from 'svelte';
  import TvPair from '../tv/TvPair.svelte';
  import { startTv2d, type Stage, type Tv2dHandle } from './app';

  let canvas: HTMLCanvasElement | undefined = $state();
  let stage = $state<Stage>('boot');
  let idle = $state(false);
  let handle: Tv2dHandle | null = null;

  onMount(() => {
    if (!canvas) return;
    document.addEventListener('contextmenu', prevent);
    let hideTimer = 0;
    const showCursor = (): void => {
      idle = false;
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => {
        idle = true;
      }, 5000);
    };
    showCursor();
    window.addEventListener('mousemove', showCursor);
    window.addEventListener('mousedown', showCursor);
    handle = startTv2d(canvas, {
      onStage: (next) => {
        stage = next;
      }
    });
    return () => {
      window.clearTimeout(hideTimer);
      window.removeEventListener('mousemove', showCursor);
      window.removeEventListener('mousedown', showCursor);
      document.removeEventListener('contextmenu', prevent);
      handle?.destroy();
      handle = null;
    };
  });

  function prevent(event: Event): void {
    event.preventDefault();
  }

  function paired(): void {
    stage = 'boot';
    handle?.retry();
  }
</script>

<div class="tv2d" class:idle>
  <canvas bind:this={canvas} class="tv2d-canvas" aria-label="Room 310 office display"></canvas>
  {#if stage === 'pair'}
    <div class="tv2d-layer">
      <TvPair onPaired={paired} />
    </div>
  {:else if stage === 'boot'}
    <div class="tv2d-layer boot" role="status">
      <p>Room 310</p>
    </div>
  {/if}
</div>
