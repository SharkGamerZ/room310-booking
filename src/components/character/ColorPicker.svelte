<script lang="ts">
  /**
   * Colour picker for one channel of a character look (task E2).
   *
   * Curated swatches plus a native colour input and a hex field, so the editor
   * can offer reviewed colours without taking free choice away. Plain props:
   * `value` in, `onchange` out; the component owns no look state. The optional
   * lock button is here for the editor's per-category randomize locks.
   */
  import { normalizeHex, type Palette } from '../../lib/characters/palettes';
  import { palettesFor, type PaletteTarget } from '../../lib/characters/palettes.data';

  let {
    value,
    label = 'Colour',
    target = 'clothing',
    palettes,
    recent = [],
    locked = false,
    lockable = false,
    disabled = false,
    onchange,
    onlockchange
  }: {
    /** Current colour, `#rrggbb`. */
    value: string;
    label?: string;
    /** Palette set to show when `palettes` is not given. */
    target?: PaletteTarget;
    /** Override the curated set, for a custom channel. */
    palettes?: readonly Palette[];
    /** Recently used colours, newest first. */
    recent?: readonly string[];
    locked?: boolean;
    /** Show a lock button next to the label. */
    lockable?: boolean;
    disabled?: boolean;
    onchange?: (hex: string) => void;
    onlockchange?: (locked: boolean) => void;
  } = $props();

  const groups = $derived(palettes ?? palettesFor(target));
  const current = $derived(normalizeHex(value) ?? '#000000');
  const selected = $derived(normalizeHex(value));
  const recentValid = $derived.by(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const entry of recent) {
      const hex = normalizeHex(entry);
      if (hex && !seen.has(hex)) {
        seen.add(hex);
        out.push(hex);
      }
    }
    return out.slice(0, 8);
  });

  let draft = $state('');
  let editing = $state(false);
  let invalid = $state(false);

  $effect(() => {
    if (!editing) {
      draft = value;
      invalid = false;
    }
  });

  function commit(hex: string): void {
    const next = normalizeHex(hex);
    if (!next || next === selected) {
      return;
    }
    onchange?.(next);
  }

  function onHexInput(event: Event): void {
    const text = (event.currentTarget as HTMLInputElement).value;
    draft = text;
    const next = normalizeHex(text);
    invalid = text.trim().length > 0 && next === null;
    if (next) {
      commit(next);
    }
  }

  function onHexBlur(): void {
    editing = false;
    const next = normalizeHex(draft);
    if (!next) {
      draft = value;
      invalid = false;
      return;
    }
    draft = next;
    commit(next);
  }

  function onColorInput(event: Event): void {
    commit((event.currentTarget as HTMLInputElement).value);
  }

  function toggleLock(): void {
    onlockchange?.(!locked);
  }
</script>

<div class="picker" class:disabled>
  <div class="head">
    <span class="label">{label}</span>
    <span class="current">
      <span class="dot" style:background={current} aria-hidden="true"></span>
      <span class="hex">{current}</span>
    </span>
    {#if lockable}
      <button
        type="button"
        class="lock"
        class:on={locked}
        aria-pressed={locked}
        aria-label={locked ? `Unlock ${label.toLowerCase()} colour` : `Lock ${label.toLowerCase()} colour`}
        {disabled}
        onclick={toggleLock}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          {#if locked}
            <rect x="4.5" y="8.5" width="11" height="8" rx="1.5"></rect>
            <path d="M7 8.5V6.5a3 3 0 0 1 6 0v2"></path>
          {:else}
            <rect x="4.5" y="8.5" width="11" height="8" rx="1.5"></rect>
            <path d="M7 8.5V6.5a3 3 0 0 1 5.7-1.3"></path>
          {/if}
        </svg>
      </button>
    {/if}
  </div>

  <div class="groups">
    {#each groups as palette (palette.id)}
      <fieldset>
        <legend>{palette.label}</legend>
        <div class="swatches">
          {#each palette.swatches as swatch (swatch.hex)}
            <button
              type="button"
              class="swatch"
              class:selected={selected === swatch.hex}
              aria-pressed={selected === swatch.hex}
              aria-label={`${swatch.name}, ${swatch.hex}`}
              title={`${swatch.name} · ${swatch.hex}`}
              {disabled}
              onclick={() => commit(swatch.hex)}
            >
              <span class="chip" style:background={swatch.hex} aria-hidden="true">
                {#if selected === swatch.hex}
                  <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.2 5 8.7l4.5-5.2"></path></svg>
                {/if}
              </span>
              <span class="name">{swatch.name}</span>
            </button>
          {/each}
        </div>
      </fieldset>
    {/each}

    {#if recentValid.length > 0}
      <fieldset>
        <legend>Recent</legend>
        <div class="recent">
          {#each recentValid as hex (hex)}
            <button
              type="button"
              class="recent-chip"
              class:selected={selected === hex}
              aria-pressed={selected === hex}
              aria-label={`Recent colour ${hex}`}
              title={hex}
              {disabled}
              onclick={() => commit(hex)}
              style:background={hex}
            ></button>
          {/each}
        </div>
      </fieldset>
    {/if}
  </div>

  <div class="free">
    <label class="native">
      <span>Custom colour</span>
      <input type="color" value={current} {disabled} oninput={onColorInput} />
    </label>
    <label class="hex-label">
      <span>Hex</span>
      <input
        type="text"
        class="hex-input"
        class:invalid
        value={draft}
        {disabled}
        maxlength="7"
        spellcheck="false"
        autocomplete="off"
        placeholder="#rrggbb"
        aria-label={`${label} hex colour`}
        onfocus={() => (editing = true)}
        oninput={onHexInput}
        onblur={onHexBlur}
        onkeydown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            (event.currentTarget as HTMLInputElement).blur();
          }
        }}
      />
    </label>
  </div>
  {#if invalid}
    <p class="error" role="status">Use a colour like #3a5a45.</p>
  {/if}
</div>

<style>
  .picker {
    display: grid;
    gap: 12px;
    color: var(--ink);
    font-size: 14px;
    line-height: 20px;
  }

  .picker.disabled {
    opacity: 0.6;
  }

  .head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
  }

  .label {
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
  }

  .current {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-left: auto;
    font-family: ui-monospace, "SFMono-Regular", Consolas, monospace;
    font-size: 12px;
    color: var(--muted);
  }

  .dot {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: 1px solid var(--line-strong);
    box-shadow: inset 0 0 0 2px var(--surface);
  }

  .lock {
    width: 44px;
    height: 44px;
    display: grid;
    place-items: center;
    margin-left: 4px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--surface);
    color: var(--muted);
    cursor: pointer;
  }

  .lock:hover {
    background: var(--accent-soft);
    color: var(--accent-soft-ink);
    border-color: var(--accent);
  }

  .lock.on {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent-soft-ink);
  }

  .lock svg {
    width: 20px;
    height: 20px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .groups {
    display: grid;
    gap: 12px;
  }

  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
  }

  legend {
    margin-bottom: 6px;
    padding: 0;
    font-size: 12px;
    font-weight: 500;
    color: var(--muted);
  }

  .swatches {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(44px, 1fr));
    gap: 6px;
  }

  .swatch {
    display: grid;
    justify-items: center;
    gap: 3px;
    min-width: 44px;
    min-height: 44px;
    padding: 3px 2px;
    border: 1px solid transparent;
    border-radius: 10px;
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }

  .swatch:hover {
    background: var(--accent-soft);
    border-color: var(--line);
  }

  .swatch.selected {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent-soft-ink);
  }

  .chip {
    width: 28px;
    height: 28px;
    display: grid;
    place-items: center;
    border-radius: 8px;
    border: 1px solid var(--line-strong);
  }

  .chip svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: #fff;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
    filter: drop-shadow(0 0 1px rgba(0, 0, 0, 0.8));
  }

  .name {
    width: 100%;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 10px;
    line-height: 12px;
    text-align: center;
  }

  .recent {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .recent-chip {
    width: 32px;
    height: 32px;
    border-radius: 8px;
    border: 1px solid var(--line-strong);
    cursor: pointer;
  }

  .recent-chip.selected {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .free {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 8px;
  }

  .native,
  .hex-label {
    display: grid;
    gap: 4px;
    font-size: 12px;
    color: var(--muted);
  }

  .native input[type="color"] {
    width: 64px;
    height: 44px;
    padding: 2px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--surface);
    cursor: pointer;
  }

  .hex-input {
    width: 104px;
    height: 44px;
    padding: 0 12px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--surface);
    color: var(--ink);
    font-family: ui-monospace, "SFMono-Regular", Consolas, monospace;
    font-size: 13px;
  }

  .hex-input:focus-visible,
  .native input:focus-visible,
  .swatch:focus-visible,
  .recent-chip:focus-visible,
  .lock:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }

  .hex-input.invalid {
    border-color: var(--danger);
  }

  .error {
    margin: 0;
    color: var(--danger);
    font-size: 13px;
  }

  button:disabled,
  input:disabled {
    cursor: not-allowed;
  }

  @media (prefers-reduced-motion: reduce) {
    .swatch,
    .lock {
      transition: none;
    }
  }
</style>
