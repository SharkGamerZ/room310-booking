<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { api, ApiError, whiteboardImageUrl, type WhiteboardState } from '../lib/api';
  import type { RoomHandle } from '../lib/room3d/index';
  import {
    BOARD_COLOURS,
    BOARD_HEIGHT,
    BOARD_MAX_BYTES,
    BOARD_WIDTH,
    BRUSH_SIZES,
    DrawHistory,
    ENCODE_STEPS,
    addPoint,
    paintAll,
    paintStroke,
    toBoardPoint,
    type Stroke,
    type ToolId
  } from '../lib/whiteboard-draw';

  let {
    room,
    open = $bindable(false)
  }: {
    room: RoomHandle | null;
    open?: boolean;
  } = $props();

  // ------------------------------------------------------------------ sync
  // The shared drawing is shown on the board in the 3D room. This component
  // keeps that texture current: on mount, when the tab comes back, and every
  // minute, so everyone ends up seeing the same board.

  /** Version shown by the current room mount: undefined = nothing loaded yet. */
  let shown: number | null | undefined = undefined;

  async function syncBoard(): Promise<void> {
    const target = room;
    if (!target || document.visibilityState === 'hidden') return;
    try {
      const state = await api.whiteboard();
      if (target !== room) return;
      const version = state.drawn ? state.version : null;
      if (version === shown) return;
      shown = version;
      await target.setWhiteboard(version === null ? null : whiteboardImageUrl(version));
    } catch {
      // Offline or a bad answer: the room keeps the board it already shows.
    }
  }

  $effect(() => {
    if (!room) return;
    untrack(() => {
      shown = undefined;
      void syncBoard();
    });
  });

  onMount(() => {
    const timer = setInterval(() => void syncBoard(), 60_000);
    const onVisible = () => void syncBoard();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  });

  // ------------------------------------------------------------- overlay

  let tool = $state<ToolId>('pen');
  let colour = $state(BOARD_COLOURS[1].hex);
  let sizeId = $state(BRUSH_SIZES[1].id);
  let loading = $state(true);
  let busy = $state(false);
  let error = $state('');
  let confirming = $state<'none' | 'clear' | 'discard'>('none');
  let info = $state<WhiteboardState | null>(null);
  /** Short notice (a role=status line that clears itself), e.g. after a 409. */
  let notice = $state('');
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  let revision = $state(0);

  let dialog = $state<HTMLDivElement | undefined>(undefined);
  let stage = $state<HTMLDivElement | undefined>(undefined);
  let canvas = $state<HTMLCanvasElement | undefined>(undefined);
  let boxW = $state(0);
  let boxH = $state(0);

  const history = new DrawHistory();
  let baseImage: HTMLImageElement | null = null;
  let committed: HTMLCanvasElement | null = null;
  let live: Stroke | null = null;
  let livePointer: number | null = null;
  let frame = 0;
  let returnFocus: HTMLElement | null = null;

  let canUndo = $derived((revision, history.canUndo()));
  let canRedo = $derived((revision, history.canRedo()));
  let dirty = $derived((revision, history.dirty()));
  let brush = $derived(BRUSH_SIZES.find((entry) => entry.id === sizeId) ?? BRUSH_SIZES[1]);

  // Fit the canvas into the stage at the board's own aspect ratio.
  let canvasW = $derived(
    boxW > 0 && boxH > 0 ? Math.floor(Math.min(boxW, boxH * (BOARD_WIDTH / BOARD_HEIGHT))) : 0
  );
  let canvasH = $derived(Math.floor(canvasW * (BOARD_HEIGHT / BOARD_WIDTH)));

  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  }

  function visibleContext(): CanvasRenderingContext2D | null {
    return canvas?.getContext('2d') ?? null;
  }

  function blit(): void {
    const ctx = visibleContext();
    if (!ctx || !committed) return;
    ctx.drawImage(committed, 0, 0);
    if (live) paintStroke(ctx, live);
  }

  function scheduleBlit(): void {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      blit();
    });
  }

  function repaintCommitted(): void {
    const ctx = committed?.getContext('2d');
    if (!ctx) return;
    paintAll(ctx, baseImage, history.active());
    blit();
    revision += 1;
  }

  function loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('The board picture could not be loaded.'));
      image.src = url;
    });
  }

  async function prepare(): Promise<void> {
    loading = true;
    error = '';
    notice = '';
    confirming = 'none';
    history.reset();
    baseImage = null;
    live = null;
    livePointer = null;
    revision += 1;
    await tick();
    committed = document.createElement('canvas');
    committed.width = BOARD_WIDTH;
    committed.height = BOARD_HEIGHT;
    try {
      info = await api.whiteboard();
      if (info.drawn && info.version !== null) {
        baseImage = await loadImage(whiteboardImageUrl(info.version));
      }
    } catch (caught) {
      error =
        caught instanceof Error ? caught.message : 'The board could not be loaded.';
    }
    repaintCommitted();
    loading = false;
  }

  let wasOpen = false;
  $effect(() => {
    if (open && !wasOpen) {
      wasOpen = true;
      returnFocus = document.activeElement as HTMLElement | null;
      document.documentElement.style.overflow = 'hidden';
      void prepare().then(() => tick()).then(() => dialog?.focus({ preventScroll: true }));
    } else if (!open && wasOpen) {
      wasOpen = false;
      document.documentElement.style.overflow = '';
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      committed = null;
      baseImage = null;
      live = null;
      returnFocus?.focus({ preventScroll: true });
      returnFocus = null;
    }
  });

  $effect(() => {
    const element = stage;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      boxW = element.clientWidth;
      boxH = element.clientHeight;
    });
    observer.observe(element);
    boxW = element.clientWidth;
    boxH = element.clientHeight;
    return () => observer.disconnect();
  });

  // Resizing the canvas element never clears it: its bitmap stays 1024 x 660.
  $effect(() => {
    if (canvas && canvas.width !== BOARD_WIDTH) {
      canvas.width = BOARD_WIDTH;
      canvas.height = BOARD_HEIGHT;
      blit();
    }
  });

  // ------------------------------------------------------------- drawing

  function startStroke(event: PointerEvent): void {
    if (!canvas || loading || busy || confirming !== 'none') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (livePointer !== null) return;
    event.preventDefault();
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Some browsers throw for a pointer that is already gone.
    }
    const point = toBoardPoint(event.clientX, event.clientY, canvas.getBoundingClientRect());
    const pressure = event.pointerType === 'pen';
    livePointer = event.pointerId;
    live = {
      type: 'stroke',
      tool,
      colour,
      size: brush.width,
      pressure,
      points: [{ ...point, p: pressure && event.pressure > 0 ? event.pressure : 0.5 }]
    };
    scheduleBlit();
  }

  function moveStroke(event: PointerEvent): void {
    if (!canvas || !live || event.pointerId !== livePointer) return;
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const events =
      typeof event.getCoalescedEvents === 'function' && event.getCoalescedEvents().length > 0
        ? event.getCoalescedEvents()
        : [event];
    let added = false;
    for (const item of events) {
      const point = toBoardPoint(item.clientX, item.clientY, rect);
      const p = live.pressure && item.pressure > 0 ? item.pressure : 0.5;
      added = addPoint(live, { ...point, p }) || added;
    }
    if (added) scheduleBlit();
  }

  function endStroke(event: PointerEvent): void {
    if (!live || event.pointerId !== livePointer) return;
    const finished = live;
    live = null;
    livePointer = null;
    if (event.type !== 'pointercancel') {
      history.push(finished);
      const ctx = committed?.getContext('2d');
      if (ctx) paintStroke(ctx, finished);
    }
    blit();
    revision += 1;
  }

  function undo(): void {
    if (history.undo()) repaintCommitted();
  }

  function redo(): void {
    if (history.redo()) repaintCommitted();
  }

  function clearBoard(): void {
    history.push({ type: 'clear' });
    confirming = 'none';
    repaintCommitted();
  }

  // ---------------------------------------------------------------- save

  function toBlob(type: string, quality?: number): Promise<Blob | null> {
    return new Promise((resolve) => {
      if (committed) committed.toBlob(resolve, type, quality);
      else resolve(null);
    });
  }

  /** PNG first; when it is over the limit, WebP at falling quality. */
  async function encode(): Promise<Blob | null> {
    for (const step of ENCODE_STEPS) {
      const blob = await toBlob(step.type, step.quality);
      // A browser without WebP hands back a PNG: skip it, it is the same file.
      if (!blob || blob.type !== step.type) continue;
      if (blob.size <= BOARD_MAX_BYTES) return blob;
    }
    return null;
  }

  /** The save id the drawing starts from: the newest one the overlay loaded, 0 before anyone drew. */
  function baseVersion(): number {
    return info?.drawn && info.version !== null ? info.version : 0;
  }

  function showNotice(text: string): void {
    notice = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (notice = ''), 6000);
  }

  /**
   * Someone else saved first (409). Load their board as the new base, keep this person's strokes on top
   * (undo/redo still work) and tell them; the next Save is against the newer version.
   */
  async function reloadAfterConflict(latest: WhiteboardState | null): Promise<void> {
    try {
      info = latest ?? (await api.whiteboard());
      baseImage =
        info.drawn && info.version !== null ? await loadImage(whiteboardImageUrl(info.version)) : null;
      repaintCommitted();
      // The room shows the newer board too, without waiting for the next sync.
      shown = info.drawn ? info.version : null;
      void room?.setWhiteboard(info.drawn && info.version !== null ? whiteboardImageUrl(info.version) : null);
      showNotice('Someone else just saved the board. It is reloaded, with your strokes on top. Save again to keep both.');
    } catch {
      error = 'Someone else saved the board and the new version could not be loaded. Close and open the board again.';
    }
  }

  async function save(): Promise<void> {
    if (busy || loading || !committed) return;
    busy = true;
    error = '';
    try {
      const blob = await encode();
      if (!blob) {
        error = 'This drawing is too detailed to save. Undo a few strokes or erase some.';
        return;
      }
      const result = await api.saveWhiteboard(blob, baseVersion());
      history.markSaved();
      revision += 1;
      // Hand the room a copy so the overlay can keep (or drop) its own canvas.
      const copy = document.createElement('canvas');
      copy.width = BOARD_WIDTH;
      copy.height = BOARD_HEIGHT;
      copy.getContext('2d')?.drawImage(committed, 0, 0);
      shown = result.version;
      void room?.setWhiteboard(copy);
      open = false;
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409 && caught.code === 'board_changed') {
        const board = caught.extra.board as WhiteboardState | undefined;
        await reloadAfterConflict(board && typeof board === 'object' ? board : null);
        return;
      }
      error =
        caught instanceof ApiError && caught.code === 'offline'
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : 'The drawing could not be saved.';
    } finally {
      busy = false;
    }
  }

  function requestClose(): void {
    if (busy) return;
    if (dirty && confirming !== 'discard') {
      confirming = 'discard';
      return;
    }
    confirming = 'none';
    open = false;
  }

  // ------------------------------------------------------------ keyboard

  function focusable(): HTMLElement[] {
    if (!dialog) return [];
    return [
      ...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]')
    ].filter((element) => element.offsetParent !== null);
  }

  function onKeydown(event: KeyboardEvent): void {
    if (!open) return;
    // The overlay owns the keyboard: nothing reaches the room or the booking page.
    event.stopPropagation();
    const key = event.key.toLowerCase();
    if (event.key === 'Escape') {
      event.preventDefault();
      if (confirming !== 'none') confirming = 'none';
      else requestClose();
    } else if ((event.ctrlKey || event.metaKey) && key === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    } else if ((event.ctrlKey || event.metaKey) && key === 'y') {
      event.preventDefault();
      redo();
    } else if (event.key === 'Tab') {
      const items = focusable();
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  function minutesAgo(iso: string): string {
    const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    return `${Math.round(hours / 24)} d ago`;
  }

  let status = $derived(
    info?.drawn && info.savedAt
      ? `Last saved ${info.by ? `by ${info.by} ` : ''}${minutesAgo(info.savedAt)}`
      : 'Nobody has drawn on it yet'
  );
</script>

<svelte:window onkeydowncapture={onKeydown} />

<!-- A keyboard way into the board: the canvas of the room is aria-hidden. -->
<button class="visually-hidden" type="button" onclick={() => (open = true)}>
  Open the whiteboard
</button>

{#if open}
  <div class="wb-root" use:portal>
    <button
      class="wb-backdrop"
      type="button"
      tabindex="-1"
      aria-label="Close the whiteboard"
      onclick={requestClose}
    ></button>

    <div
      class="wb"
      bind:this={dialog}
      role="dialog"
      aria-modal="true"
      aria-labelledby="wb-title"
      tabindex="-1"
    >
      <header class="wb-head">
        <div class="wb-titles">
          <h2 id="wb-title">Whiteboard</h2>
          <p class="wb-status">{status}</p>
        </div>
        <button class="wb-icon wb-close" type="button" aria-label="Close" onclick={requestClose}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
      </header>

      <div class="wb-stage" bind:this={stage}>
        <canvas
          class="wb-canvas"
          class:wb-eraser={tool === 'eraser'}
          bind:this={canvas}
          width={BOARD_WIDTH}
          height={BOARD_HEIGHT}
          style:width={canvasW ? `${canvasW}px` : undefined}
          style:height={canvasH ? `${canvasH}px` : undefined}
          aria-label="Drawing area"
          onpointerdown={startStroke}
          onpointermove={moveStroke}
          onpointerup={endStroke}
          onpointercancel={endStroke}
          oncontextmenu={(event) => event.preventDefault()}
        ></canvas>
        {#if loading}
          <p class="wb-loading" role="status">Loading the board…</p>
        {/if}
      </div>

      {#if notice}
        <p class="wb-notice" role="status">{notice}</p>
      {/if}
      {#if error}
        <p class="wb-error" role="alert">{error}</p>
      {/if}

      {#if confirming === 'clear'}
        <div class="wb-confirm" role="alertdialog" aria-label="Clear the board">
          <p>Clear the whole board? You can still undo until you save.</p>
          <div class="wb-confirm-buttons">
            <button class="button button-secondary" type="button" onclick={() => (confirming = 'none')}>Keep it</button>
            <button class="button button-danger" type="button" onclick={clearBoard}>Clear</button>
          </div>
        </div>
      {:else if confirming === 'discard'}
        <div class="wb-confirm" role="alertdialog" aria-label="Discard changes">
          <p>You have not saved this drawing. Close without saving?</p>
          <div class="wb-confirm-buttons">
            <button class="button button-secondary" type="button" onclick={() => (confirming = 'none')}>Keep drawing</button>
            <button
              class="button button-danger"
              type="button"
              onclick={() => {
                confirming = 'none';
                open = false;
              }}
            >
              Discard
            </button>
          </div>
        </div>
      {:else}
        <div class="wb-tools">
          <div class="wb-group" role="group" aria-label="Tool">
            <button
              class="wb-icon"
              class:on={tool === 'pen'}
              type="button"
              aria-pressed={tool === 'pen'}
              aria-label="Pen"
              title="Pen"
              onclick={() => (tool = 'pen')}
            >
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19l-4 1z" />
                <path d="m14 7 3 3" />
              </svg>
            </button>
            <button
              class="wb-icon"
              class:on={tool === 'marker'}
              type="button"
              aria-pressed={tool === 'marker'}
              aria-label="Highlighter"
              title="Highlighter"
              onclick={() => (tool = 'marker')}
            >
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <path d="m9 11 4 4M5 19l3-1 9-9-3-3-9 9-1 3z" />
                <path d="M13 7l3-3 4 4-3 3" />
                <path d="M4 21h8" stroke-width="2.6" opacity=".45" />
              </svg>
            </button>
            <button
              class="wb-icon"
              class:on={tool === 'eraser'}
              type="button"
              aria-pressed={tool === 'eraser'}
              aria-label="Eraser"
              title="Eraser"
              onclick={() => (tool = 'eraser')}
            >
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <path d="m7 20-3-3a2 2 0 0 1 0-2.8L14.2 4a2 2 0 0 1 2.8 0l3 3a2 2 0 0 1 0 2.8L11 19.5V20z" />
                <path d="M9 12.5 15.5 19M12 20h8" />
              </svg>
            </button>
          </div>

          <div class="wb-group" role="group" aria-label="Brush size">
            {#each BRUSH_SIZES as entry (entry.id)}
              <button
                class="wb-icon wb-size"
                class:on={sizeId === entry.id}
                type="button"
                aria-pressed={sizeId === entry.id}
                aria-label={`${entry.label} brush`}
                title={`${entry.label} brush`}
                onclick={() => (sizeId = entry.id)}
              >
                <span
                  class="wb-dot"
                  style:width={`${Math.max(4, entry.width * 0.85)}px`}
                  style:height={`${Math.max(4, entry.width * 0.85)}px`}
                ></span>
              </button>
            {/each}
          </div>

          <div class="wb-group wb-colours" role="group" aria-label="Colour" class:dim={tool === 'eraser'}>
            {#each BOARD_COLOURS as entry (entry.id)}
              <button
                class="wb-swatch"
                class:on={colour === entry.hex && tool !== 'eraser'}
                type="button"
                style:--swatch={entry.hex}
                aria-pressed={colour === entry.hex}
                aria-label={entry.label}
                title={entry.label}
                onclick={() => {
                  colour = entry.hex;
                  if (tool === 'eraser') tool = 'pen';
                }}
              ></button>
            {/each}
          </div>

          <div class="wb-group wb-actions">
            <button
              class="wb-icon"
              type="button"
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              disabled={!canUndo || busy}
              onclick={undo}
            >
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <path d="M9 14 4 9l5-5" />
                <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
              </svg>
            </button>
            <button
              class="wb-icon"
              type="button"
              aria-label="Redo"
              title="Redo (Ctrl+Shift+Z)"
              disabled={!canRedo || busy}
              onclick={redo}
            >
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <path d="m15 14 5-5-5-5" />
                <path d="M20 9H10a6 6 0 0 0 0 12h3" />
              </svg>
            </button>
            <button
              class="button button-secondary wb-text-button"
              type="button"
              disabled={busy || loading}
              onclick={() => (confirming = 'clear')}
            >
              Clear
            </button>
            <button
              class="button wb-save"
              type="button"
              disabled={busy || loading || !dirty}
              onclick={save}
            >
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      {/if}
    </div>
  </div>
{/if}

<style>
  .wb-root {
    position: fixed;
    inset: 0;
    z-index: 80;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .wb-backdrop {
    position: absolute;
    inset: 0;
    width: 100%;
    padding: 0;
    background: var(--overlay);
    border: 0;
    cursor: default;
  }

  .wb {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: min(1120px, calc(100vw - 32px));
    height: min(860px, calc(100dvh - 32px));
    padding: 14px 16px 16px;
    background: var(--raised);
    border: 1px solid var(--line);
    border-radius: 20px;
    box-shadow: var(--shadow-pop);
    color: var(--ink);
    outline: none;
  }

  .wb-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .wb-titles h2 {
    margin: 0;
    font-size: 20px;
    font-weight: 650;
    line-height: 26px;
  }

  .wb-status {
    margin: 0;
    color: var(--muted);
    font-size: 13px;
    line-height: 18px;
  }

  .wb-stage {
    position: relative;
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    min-height: 0;
  }

  .wb-canvas {
    display: block;
    background: #fff;
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    box-shadow: var(--shadow-card);
    cursor: crosshair;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }

  .wb-canvas.wb-eraser {
    cursor: cell;
  }

  .wb-loading {
    position: absolute;
    margin: 0;
    padding: 8px 14px;
    background: var(--raised);
    border: 1px solid var(--line);
    border-radius: 999px;
    color: var(--muted);
    font-size: 14px;
  }

  .wb-notice {
    margin: 0;
    padding: 8px 12px;
    background: var(--accent-soft);
    border-radius: 10px;
    color: var(--accent-soft-ink);
    font-size: 14px;
    line-height: 20px;
  }
  .wb-error {
    margin: 0;
    padding: 8px 12px;
    background: var(--danger-soft);
    border-radius: 10px;
    color: var(--danger);
    font-size: 14px;
    line-height: 20px;
  }

  .wb-tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 18px;
  }

  .wb-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .wb-actions {
    margin-left: auto;
  }

  .wb-colours.dim {
    opacity: 0.45;
  }

  .wb-icon {
    display: inline-flex;
    width: 44px;
    height: 44px;
    align-items: center;
    justify-content: center;
    padding: 0;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 12px;
    color: var(--ink);
    cursor: pointer;
  }

  .wb-icon:hover:not(:disabled) {
    background: var(--surface-hover);
  }

  .wb-icon.on {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent-soft-ink);
  }

  .wb-icon:disabled {
    cursor: not-allowed;
    opacity: 0.4;
  }

  .wb-close {
    flex: none;
  }

  .wb-dot {
    display: block;
    background: currentColor;
    border-radius: 50%;
  }

  .wb-swatch {
    width: 34px;
    height: 34px;
    padding: 0;
    background: var(--swatch);
    border: 2px solid var(--raised);
    border-radius: 50%;
    box-shadow: 0 0 0 1px var(--line-strong);
    cursor: pointer;
  }

  .wb-swatch.on {
    box-shadow:
      0 0 0 2px var(--raised),
      0 0 0 4px var(--accent);
  }

  .wb-text-button {
    min-height: 44px;
    padding: 0 14px;
  }

  .wb-save {
    min-height: 44px;
    min-width: 84px;
  }

  .wb-confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px 16px;
    padding: 10px 12px;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 14px;
  }

  .wb-confirm p {
    margin: 0;
    font-size: 15px;
    line-height: 22px;
  }

  .wb-confirm-buttons {
    display: flex;
    gap: 8px;
  }

  .wb-confirm-buttons .button {
    min-height: 44px;
  }

  .wb button:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }

  @media (max-width: 640px) {
    .wb {
      width: 100vw;
      height: 100dvh;
      padding: calc(10px + env(safe-area-inset-top)) 12px calc(12px + env(safe-area-inset-bottom));
      border: 0;
      border-radius: 0;
      box-shadow: none;
    }

    .wb-tools {
      gap: 8px 12px;
    }

    .wb-actions {
      width: 100%;
      margin-left: 0;
    }

    .wb-actions .wb-save {
      flex: 1;
    }

    .wb-swatch {
      width: 32px;
      height: 32px;
    }

    .wb-colours {
      gap: 8px;
    }
  }
</style>
