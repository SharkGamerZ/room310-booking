<script lang="ts">
  /**
   * The colour area under the part grid (task E4). The editor hands it the look, the selected part
   * and a `update(mutate)` function through its `colorPicker` snippet; this file puts one E2
   * ColorPicker per colour channel of the selected part into it, adds the body and face colours,
   * the "link hair colours" switch and the Randomize button (E2's randomize.ts).
   */
  import ColorPicker from './ColorPicker.svelte';
  import { setPartColor } from '../../lib/characters/editor-state';
  import type { PaletteTarget } from '../../lib/characters/palettes.data';
  import { randomizeLook } from '../../lib/characters/randomize';
  import type { ChannelFamily, Look, SlimIndex, SlimPart, Slot } from '../../lib/characters/types';

  let {
    look,
    part,
    slot,
    update,
    index
  }: {
    look: Look;
    part: SlimPart | null;
    slot: Slot | null;
    update: (mutate: (draft: Look) => void) => void;
    index: SlimIndex;
  } = $props();

  const HAIR_SLOTS: readonly Slot[] = ['hair', 'beard', 'moustache'];

  let linkHair = $state(true);
  let recent = $state<string[]>([]);
  let randomCount = $state(0);

  const channels = $derived(
    part ? Object.entries(part.channels).filter(([, info]) => info.family !== 'skin') : []
  );
  const isTattoo = $derived(part?.category === 'tattoo');
  const tattoo = $derived(isTattoo && part ? (look.tattoos ?? []).find((entry) => entry.id === part.id) ?? null : null);
  const hairLinked = $derived(!!slot && HAIR_SLOTS.includes(slot));

  function targetFor(family: ChannelFamily): PaletteTarget {
    if (family === 'hair') return 'hair';
    if (family === 'frame') return 'metals';
    if (family === 'skin') return 'skin';
    return 'clothing';
  }

  function colourOf(channel: string, info: { default: string }): string {
    if (!slot) return info.default;
    return look.wear[slot]?.colors?.[channel] ?? info.default;
  }

  function remember(hex: string): void {
    recent = [hex, ...recent.filter((entry) => entry !== hex)].slice(0, 8);
  }

  function setChannel(channel: string, family: ChannelFamily, hex: string): void {
    remember(hex);
    const picked = part;
    if (!picked) return;
    update((draft) => {
      setPartColor(draft, picked, channel, hex);
      // Hair, beard and moustache follow each other's main colour while linked.
      if (linkHair && hairLinked && family === 'hair' && channel === 'main') {
        for (const other of HAIR_SLOTS) {
          const item = draft.wear[other];
          const itemPart = item ? index.parts[item.id] : undefined;
          if (item && itemPart?.channels.main?.family === 'hair') {
            item.colors = { ...(item.colors ?? {}), main: hex };
          }
        }
      }
    });
  }

  function setTattooColour(hex: string): void {
    remember(hex);
    const picked = part;
    if (!picked) return;
    update((draft) => {
      const entry = (draft.tattoos ?? []).find((item) => item.id === picked.id);
      if (entry) entry.color = hex;
    });
  }

  function setBody(skin: string): void {
    remember(skin);
    update((draft) => {
      draft.body.skin = skin;
    });
  }

  function setFace(which: 'eyes' | 'brows' | 'mouth', hex: string): void {
    remember(hex);
    update((draft) => {
      draft.face[which].color = hex;
    });
  }

  function randomize(): void {
    randomCount += 1;
    const next = randomizeLook(look, index, { seed: `${Date.now()}-${randomCount}` });
    update((draft) => {
      draft.body = next.body;
      draft.face = next.face;
      draft.wear = next.wear;
      if (next.tattoos) draft.tattoos = next.tattoos;
      else delete draft.tattoos;
      if (next.mug) draft.mug = next.mug;
    });
  }
</script>

<section class="colors" aria-label="Colours">
  <div class="row">
    <h3>Colours</h3>
    <button type="button" class="ui-btn rand" onclick={randomize}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="4" y="4" width="16" height="16" rx="3" />
        <circle cx="9" cy="9" r="1" fill="currentColor" />
        <circle cx="15" cy="15" r="1" fill="currentColor" />
        <circle cx="15" cy="9" r="1" fill="currentColor" />
        <circle cx="9" cy="15" r="1" fill="currentColor" />
      </svg>
      Randomize
    </button>
  </div>

  {#if part && isTattoo && tattoo}
    <p class="who">{part.name}</p>
    <ColorPicker value={tattoo.color} label="Ink" target="clothing" {recent} onchange={setTattooColour} />
  {:else if part && channels.length > 0}
    <p class="who">{part.name}</p>
    {#each channels as [channel, info] (channel)}
      <ColorPicker
        value={colourOf(channel, info)}
        label={info.label ?? channel}
        target={targetFor(info.family)}
        {recent}
        onchange={(hex) => setChannel(channel, info.family, hex)}
      />
    {/each}
    {#if hairLinked}
      <label class="link">
        <input type="checkbox" bind:checked={linkHair} />
        <span>Link hair, beard and moustache colours</span>
      </label>
    {/if}
  {:else}
    <p class="hint">
      {part ? `${part.name} has no colours of its own.` : 'Pick a part above to change its colours.'}
    </p>
  {/if}

  <details class="body">
    <summary>Skin, eyes, brows and mouth</summary>
    <ColorPicker value={look.body.skin} label="Skin" target="skin" {recent} onchange={setBody} />
    <ColorPicker value={look.face.eyes.color} label="Eyes" target="eyes" {recent} onchange={(hex) => setFace('eyes', hex)} />
    <ColorPicker value={look.face.brows.color} label="Brows" target="brows" {recent} onchange={(hex) => setFace('brows', hex)} />
    <ColorPicker value={look.face.mouth.color} label="Mouth" target="mouth" {recent} onchange={(hex) => setFace('mouth', hex)} />
  </details>
</section>

<style>
  .colors {
    display: grid;
    gap: 12px;
    padding: 14px 0 4px;
    border-top: 1px solid var(--line, #ccc);
    color: var(--ink, #111);
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  h3 {
    margin: 0;
    font: 650 15px/20px var(--font-sans, system-ui);
  }
  .who {
    margin: 0;
    color: var(--muted, #666);
    font: 500 13px/18px var(--font-sans, system-ui);
  }
  .hint {
    margin: 0;
    color: var(--muted, #666);
    font: 400 13px/18px var(--font-sans, system-ui);
  }
  .rand {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
  }
  .link {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    font: 500 14px/20px var(--font-sans, system-ui);
  }
  .link input {
    width: 20px;
    height: 20px;
    accent-color: var(--accent, #3a6ea5);
  }
  .body {
    border-top: 1px solid var(--line, #ccc);
    padding-top: 6px;
  }
  .body summary {
    display: flex;
    align-items: center;
    min-height: 44px;
    cursor: pointer;
    font: 600 14px/20px var(--font-sans, system-ui);
  }
  .body[open] {
    display: grid;
    gap: 12px;
  }
</style>
