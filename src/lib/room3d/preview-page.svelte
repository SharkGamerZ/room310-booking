<script lang="ts">
  /**
   * Dev-only page for task E2: the live preview and the colour picker side by
   * side, plus Randomize. `?sheet=1` draws six seeded looks in one image for
   * the visual check. Not linked from the app; nothing in src/components
   * imports this file.
   */
  import { onMount } from 'svelte';
  import '../../app.css';
  import CharacterPreview from '../../components/character/CharacterPreview.svelte';
  import ColorPicker from '../../components/character/ColorPicker.svelte';
  import { randomizeLook, type ColourLock } from '../characters/randomize';
  import { palettesFor, type PaletteTarget } from '../characters/palettes.data';
  import type { Look, SlimIndex, Slot } from '../characters/types';

  declare global {
    interface Window {
      __previewPageReady?: boolean;
      __previewPageError?: string;
      __previewInfo?: unknown;
    }
  }

  const params = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
  const sheet = params.has('sheet');
  const spin = params.get('spin') !== '0';
  const readyTarget = sheet ? 6 : 1;

  const BASE_LOOK: Look = {
    version: 1,
    id: 'dev-character',
    name: 'Dev character',
    body: { height: 1.78, build: 'slim', legs: 'average', head: 'standard', skin: '#e8b592' },
    face: {
      eyes: { style: 'round', color: '#3b2a20' },
      brows: { style: 'straight', color: '#2a201a' },
      mouth: { style: 'smile', color: '#9a4b3c' },
      nose: 'small'
    },
    wear: {
      hair: { id: 'short-crop', colors: { main: '#4d3427', fade: '#8e684e' } },
      top: { id: 'tee-crew', colors: { main: '#d8c8a8' } },
      bottom: { id: 'jeans-straight', colors: { main: '#3a5578', accent: '#6f8fb5' } },
      shoes: { id: 'sneakers-low', colors: { main: '#e9e6dc', sole: '#b0b1a9' } }
    }
  };

  type PickerTarget = 'hair' | 'skin' | 'eyes' | 'brows' | 'mouth' | 'top' | 'bottom' | 'outer' | 'shoes' | 'eyewear';

  const TARGETS: Array<{ id: PickerTarget; label: string }> = [
    { id: 'hair', label: 'Hair' },
    { id: 'skin', label: 'Skin' },
    { id: 'eyes', label: 'Eyes' },
    { id: 'brows', label: 'Brows' },
    { id: 'mouth', label: 'Mouth' },
    { id: 'top', label: 'Top' },
    { id: 'bottom', label: 'Bottoms' },
    { id: 'outer', label: 'Outerwear' },
    { id: 'shoes', label: 'Shoes' },
    { id: 'eyewear', label: 'Glasses' }
  ];

  let index = $state<SlimIndex | null>(null);
  let look = $state<Look>(JSON.parse(JSON.stringify(BASE_LOOK)) as Look);
  let seed = $state(1);
  let shownSeed = $state(0);
  let target = $state<PickerTarget>('hair');
  let slotLocked = $state(false);
  let coloursLocked = $state(false);
  let recent = $state<string[]>([]);
  let pageError = $state('');
  let sheetLooks = $state<Array<{ seed: number; look: Look }>>([]);
  let readyCount = $state(0);

  const paletteTarget = $derived.by((): PaletteTarget => {
    if (target === 'hair') return 'hair';
    if (target === 'skin') return 'skin';
    if (target === 'eyes') return 'eyes';
    if (target === 'brows') return 'brows';
    if (target === 'mouth') return 'mouth';
    if (target === 'eyewear') return 'metals';
    return 'clothing';
  });

  const isWearTarget = $derived(
    target === 'hair' || target === 'top' || target === 'bottom' || target === 'outer' || target === 'shoes' || target === 'eyewear'
  );

  const pickerValue = $derived.by(() => {
    if (target === 'skin') return look.body.skin;
    if (target === 'eyes') return look.face.eyes.color;
    if (target === 'brows') return look.face.brows.color;
    if (target === 'mouth') return look.face.mouth.color;
    if (target === 'hair') return look.wear.hair?.colors?.main ?? '#4d3427';
    const item = look.wear[target as Slot];
    return item?.colors?.main ?? '#8e8f91';
  });

  const targetHasItem = $derived.by(() => {
    if (target === 'skin' || target === 'eyes' || target === 'brows' || target === 'mouth' || target === 'hair') {
      return true;
    }
    return Boolean(look.wear[target as Slot]);
  });

  function clone(lookToCopy: Look): Look {
    return JSON.parse(JSON.stringify(lookToCopy)) as Look;
  }

  function markReady(info?: unknown): void {
    window.__previewInfo = info;
    readyCount += 1;
    if (readyCount >= readyTarget) {
      window.__previewPageReady = true;
      document.body.dataset.ready = 'true';
    }
  }

  function onPreviewError(message: string): void {
    window.__previewPageError = message;
    pageError = message;
  }

  onMount(() => {
    void (async () => {
      try {
        const response = await fetch('/room3d/habbo/parts/index.slim.json');
        if (!response.ok) {
          throw new Error(`part index: HTTP ${response.status}`);
        }
        index = (await response.json()) as SlimIndex;
        if (sheet) {
          sheetLooks = Array.from({ length: 6 }, (_, position) => {
            const seedForLook = 101 + position;
            return {
              seed: seedForLook,
              look: randomizeLook(BASE_LOOK, index!, { seed: seedForLook })
            };
          });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        window.__previewPageError = message;
        pageError = message;
      }
    })();
  });

  function applyColour(hex: string): void {
    recent = [hex, ...recent.filter((entry) => entry !== hex)].slice(0, 8);
    const next = clone(look);
    if (target === 'skin') {
      next.body.skin = hex;
    } else if (target === 'eyes') {
      next.face.eyes.color = hex;
    } else if (target === 'brows') {
      next.face.brows.color = hex;
    } else if (target === 'mouth') {
      next.face.mouth.color = hex;
    } else {
      const item = next.wear[target as Slot];
      if (!item) {
        return;
      }
      item.colors = { ...item.colors, main: hex };
    }
    look = next;
  }

  function randomize(): void {
    if (!index) {
      return;
    }
    const locks: { slots: Slot[]; colours: ColourLock[] } = {
      slots: slotLocked && isWearTarget ? [target as Slot] : [],
      colours: coloursLocked ? ['skin', 'eyes', 'brows', 'mouth', 'hair', 'clothing', 'frames'] : []
    };
    look = randomizeLook(look, index, { seed, locks });
    shownSeed = seed;
    seed += 1;
  }
</script>

<svelte:head>
  <title>Room 310 · character preview dev</title>
</svelte:head>

<main class="page">
  <header class="top">
    <div>
      <p class="eyebrow">Room 310 · character customization</p>
      <h1>Character preview</h1>
    </div>
    {#if !sheet}
      <div class="actions">
        <span class="seed">Seed {shownSeed === 0 ? 'base' : shownSeed}</span>
        <button type="button" class="ui-btn primary randomize" disabled={!index} onclick={randomize}>
          Randomize
        </button>
      </div>
    {/if}
  </header>

  {#if pageError}
    <p class="notice error" role="alert">{pageError}</p>
  {/if}

  {#if sheet}
    <section class="contact-sheet" aria-label="Six randomized looks">
      {#each sheetLooks as entry, position (entry.seed)}
        <figure>
          <CharacterPreview
            look={entry.look}
            pose={position % 2 === 0 ? 'seated' : 'stand'}
            artPixel={position % 3 === 2 ? 3 : 2}
            showControls={false}
            autoRotate={false}
            height="300px"
            onready={markReady}
            onerror={(message) => onPreviewError(message)}
          />
          <figcaption>Seed {entry.seed} · {position % 2 === 0 ? 'seated' : 'standing'} · {entry.look.wear.hair?.id ?? 'no hair'}</figcaption>
        </figure>
      {/each}
    </section>
  {:else}
    <div class="layout">
      <section class="stage" aria-label="Live preview">
        <CharacterPreview
          {look}
          height="clamp(320px, 62vh, 640px)"
          autoRotate={spin}
          onready={markReady}
          onerror={(message) => onPreviewError(message)}
        />
      </section>

      <aside class="panel" aria-label="Colour picker">
        <div class="tabs" role="group" aria-label="Colour channel">
          {#each TARGETS as entry (entry.id)}
            <button type="button" class:on={target === entry.id} aria-pressed={target === entry.id} onclick={() => (target = entry.id)}>
              {entry.label}
            </button>
          {/each}
        </div>

        {#if targetHasItem}
          <ColorPicker
            label={TARGETS.find((entry) => entry.id === target)?.label ?? 'Colour'}
            value={pickerValue}
            target={paletteTarget}
            palettes={palettesFor(paletteTarget)}
            {recent}
            onchange={applyColour}
          />
        {:else}
          <p class="notice">No {TARGETS.find((entry) => entry.id === target)?.label.toLowerCase()} is worn. Randomize until one appears, or pick another channel.</p>
        {/if}

        <div class="locks">
          <label class="check">
            <input type="checkbox" bind:checked={slotLocked} disabled={!isWearTarget} />
            <span>Lock this slot</span>
          </label>
          <label class="check">
            <input type="checkbox" bind:checked={coloursLocked} />
            <span>Lock every colour</span>
          </label>
        </div>

        <p class="hint">
          Drag the character to turn it. The picker is a plain component: value in, change out. Randomize is
          seeded, so the same seed gives the same look.
        </p>
      </aside>
    </div>
  {/if}
</main>

<style>
  :global(body) {
    margin: 0;
    background: var(--bg);
  }

  .page {
    max-width: 1180px;
    margin: 0 auto;
    padding: 24px 16px 40px;
  }

  .top {
    display: flex;
    align-items: end;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 16px;
    margin-bottom: 16px;
  }

  .eyebrow {
    margin: 0 0 2px;
    color: var(--muted);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  h1 {
    margin: 0;
    font-size: clamp(24px, 4vw, 34px);
    line-height: 1.1;
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .seed {
    color: var(--muted);
    font-family: ui-monospace, "SFMono-Regular", Consolas, monospace;
    font-size: 13px;
  }

  .randomize {
    min-width: 132px;
  }

  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 380px;
    gap: 24px;
    align-items: start;
  }

  .stage,
  .panel {
    border: 1px solid var(--line);
    border-radius: 18px;
    background: var(--surface);
    padding: 16px;
  }

  .stage {
    min-width: 0;
  }

  .panel {
    display: grid;
    gap: 16px;
  }

  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .tabs button {
    min-height: 44px;
    padding: 0 10px;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--surface);
    color: var(--muted);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }

  .tabs button:hover {
    border-color: var(--accent);
    background: var(--accent-soft);
  }

  .tabs button.on {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent-soft-ink);
    font-weight: 600;
  }

  .tabs button:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }

  .locks {
    display: grid;
    gap: 6px;
    padding-top: 4px;
    border-top: 1px solid var(--line);
  }

  .check {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    font-size: 14px;
  }

  .check input {
    width: 20px;
    height: 20px;
    accent-color: var(--accent);
  }

  .hint,
  .notice {
    margin: 0;
    color: var(--muted);
    font-size: 13px;
    line-height: 18px;
  }

  .notice.error {
    color: var(--danger);
  }

  .contact-sheet {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 16px;
  }

  .contact-sheet figure {
    margin: 0;
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: 18px;
    background: var(--surface);
  }

  .contact-sheet figcaption {
    margin-top: 8px;
    color: var(--muted);
    font-family: ui-monospace, "SFMono-Regular", Consolas, monospace;
    font-size: 11px;
  }

  @media (max-width: 900px) {
    .layout {
      grid-template-columns: minmax(0, 1fr);
    }

    .page {
      padding: 16px 12px 32px;
    }

    .contact-sheet {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }

    .stage,
    .panel {
      padding: 12px;
      border-radius: 14px;
    }
  }

  @media (max-width: 460px) {
    .contact-sheet {
      grid-template-columns: minmax(0, 1fr);
    }

    .contact-sheet figure {
      padding: 8px;
    }
  }
</style>
