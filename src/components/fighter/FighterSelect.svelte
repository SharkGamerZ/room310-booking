<script lang="ts">
  /**
   * "Who are you?": the sign-in screen after the office code ("Choose your fighter" stays as the flavour line). Every character is
   * shown all the time (claimed or not), so one person can sign in from several devices;
   * visitors never appear (the server does not send them). Each tile is a small picture of
   * the 3D character (public/fighters/<key>.png). The tapped fighter turns around on a live
   * stage before you confirm. "Add character" makes a new person with the default look.
   */
  import { onMount } from 'svelte';
  import { api, ApiError, type CharacterEntry, type MeData } from '../../lib/api';
  import { figureFor, portraitUrl, SILVIO_KEY, type FighterFigure } from '../../lib/fighter/keys';
  import { colorSlot, initials } from '../../lib/people-colors';
  import FighterStage from './FighterStage.svelte';

  let {
    code,
    characters,
    notice = '',
    onJoined,
    onCodeRejected,
    onChangeCode,
    onReload
  }: {
    code: string;
    characters: CharacterEntry[];
    notice?: string;
    onJoined: (data: MeData) => void;
    /** The server said the office code is wrong (it was changed): back to the code step. */
    onCodeRejected: () => void;
    onChangeCode: () => void;
    /** The list is out of date (a character was removed): fetch it again. */
    onReload: () => void;
  } = $props();

  const LAST_KEY = 'room310.fighter';
  const NEW = 'new';

  let selected = $state<string | null>(null);
  let newName = $state('');
  let busy = $state(false);
  let error = $state('');
  let nameInput = $state<HTMLInputElement | null>(null);

  let chosen = $derived(characters.find((entry) => entry.id === selected) ?? null);
  let adding = $derived(selected === NEW);
  let figure = $derived<FighterFigure | null>(
    adding ? { kind: 'default', key: SILVIO_KEY } : chosen ? figureFor(chosen) : null
  );
  let overrides = $derived(new Map(characters.filter((entry) => entry.color !== null).map((entry) => [entry.name, entry.color as number])));
  let slot = $derived(adding ? colorSlot(newName.trim() || 'Silvio') : chosen ? colorSlot(chosen.name, overrides) : 4);
  let stageLabel = $derived(adding ? 'The default look, turning around' : chosen ? `${chosen.name}, turning around` : 'Pick your name');

  onMount(() => {
    try {
      const last = localStorage.getItem(LAST_KEY);
      if (last && characters.some((entry) => entry.id === last)) selected = last;
    } catch {
      // Private mode: nothing remembered.
    }
    // The 3D chunk is fetched while the person looks at the grid, so the first tap is quick.
    const idle = (window as Window & { requestIdleCallback?: (run: () => void) => number }).requestIdleCallback;
    const warm = () => void import('../../lib/fighter/stage');
    if (idle) idle(warm);
    else setTimeout(warm, 600);
  });

  function pick(id: string): void {
    selected = id;
    error = '';
    if (id === NEW) queueMicrotask(() => nameInput?.focus({ preventScroll: true }));
  }

  function messageOf(value: unknown): string {
    return value instanceof Error ? value.message : 'Something went wrong.';
  }

  function remember(id: string): void {
    try {
      localStorage.setItem(LAST_KEY, id);
    } catch {
      // Not remembered, harmless.
    }
  }

  async function enter(): Promise<void> {
    if (busy || !chosen) return;
    busy = true;
    error = '';
    try {
      const result = await api.joinAs(code, chosen.id);
      const session = await api.me();
      remember(result.person.id);
      onJoined(session);
    } catch (caught) {
      handle(caught);
    } finally {
      busy = false;
    }
  }

  async function create(): Promise<void> {
    if (busy) return;
    busy = true;
    error = '';
    try {
      const result = await api.addCharacter(code, newName);
      const session = await api.me();
      remember(result.person.id);
      onJoined(session);
    } catch (caught) {
      handle(caught);
    } finally {
      busy = false;
    }
  }

  function handle(caught: unknown): void {
    if (caught instanceof ApiError && caught.code === 'office_code') {
      onCodeRejected();
    } else if (caught instanceof ApiError && caught.code === 'not_found') {
      error = 'That character was removed. The list is refreshed.';
      selected = null;
      onReload();
    } else {
      error = messageOf(caught);
    }
  }
</script>

<main class="fs">
  <header class="head">
    <p class="eyebrow"><span>Room 310</span> · Choose your fighter</p>
    <h1>Who are you?</h1>
    <p class="lede">Tap your name. This device remembers you for 400 days.</p>
  </header>

  {#if notice}
    <p class="notice notice-warning top-note" role="status">{notice}</p>
  {/if}

  <div class="body">
    <ul class="grid" aria-label="Characters">
      {#each characters as entry (entry.id)}
        {@const fig = figureFor(entry)}
        {@const url = portraitUrl(fig)}
        {@const s = colorSlot(entry.name, overrides)}
        <li>
          <button
            type="button"
            class="tile"
            class:sel={selected === entry.id}
            aria-pressed={selected === entry.id}
            style:--pc={`var(--pc${s})`}
            onclick={() => pick(entry.id)}
          >
            <span class="pic">
              {#if url}
                <img src={url} alt="" width="120" height="160" loading="lazy" decoding="async" />
              {:else}
                <i class="ini" aria-hidden="true">{initials(entry.name)}</i>
              {/if}
            </span>
            <span class="plate">{entry.name}</span>
          </button>
        </li>
      {/each}
      <li>
        <button
          type="button"
          class="tile add"
          class:sel={adding}
          aria-pressed={adding}
          style:--pc="var(--pc4)"
          onclick={() => pick(NEW)}
        >
          <span class="pic"><i class="plus" aria-hidden="true">+</i></span>
          <span class="plate">Add me</span>
        </button>
      </li>
    </ul>

    <aside class="side" class:idle={!chosen && !adding} aria-label="Your character">
      <div class="view">
        {#if figure !== null && figure.kind === 'initials'}
          <div class="bigini" style:--pc={`var(--pc${slot})`} aria-hidden="true"><i>{initials(chosen?.name ?? '')}</i></div>
        {:else}
          <FighterStage {figure} {slot} label={stageLabel} />
        {/if}
      </div>

      {#if adding}
        <form
          class="act"
          onsubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <label class="field">
            <span>Your name</span>
            <input
              bind:this={nameInput}
              type="text"
              autocomplete="nickname"
              bind:value={newName}
              required
              maxlength="24"
              disabled={busy}
              placeholder="Name (1-24 characters)"
            />
          </label>
          <p class="small">You start with a default look. You can change it later from the menu.</p>
          <button class="button button-wide go" type="submit" disabled={busy || newName.trim() === ''}>
            {busy ? 'Adding…' : 'Add me and enter'}
          </button>
        </form>
      {:else}
        <div class="act">
          <p class="nameline">
            {#if chosen}<b>{chosen.name}</b><span>This device will sign in as {chosen.name}.</span>{:else}<b>Pick your name</b><span>Tap your name in the list.</span>{/if}
          </p>
          <button class="button button-wide go" type="button" disabled={busy || !chosen} onclick={() => void enter()}>
            {busy ? 'Entering…' : chosen ? `Enter the room as ${chosen.name}` : 'Enter the room'}
          </button>
        </div>
      {/if}
      {#if error}<p class="notice notice-error" role="alert">{error}</p>{/if}
    </aside>
  </div>

  <p class="foot">
    <button type="button" class="ui-link" onclick={onChangeCode}>Use another office code</button>
    <a class="ui-link" href="/help.html">How it works</a>
    <span>No password, no account.</span>
  </p>
</main>

<style>
  .fs {
    max-width: 1100px;
    margin: 0 auto;
    padding: 20px 16px 28px;
  }
  .head {
    margin-bottom: 14px;
  }
  .eyebrow {
    margin: 0;
    font: 700 11px/16px var(--font-sans);
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--accent);
  }
  .eyebrow span {
    color: var(--muted);
  }
  h1 {
    margin: 4px 0 0;
    font: 700 32px/36px var(--font-serif);
    letter-spacing: -0.015em;
    color: var(--ink);
  }
  .lede {
    margin: 6px 0 0;
    max-width: 46ch;
    font-size: 14px;
    line-height: 20px;
    color: var(--muted);
  }
  .top-note {
    margin-bottom: 12px;
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  /* ---- side: stage and the confirm button (pinned under the top on phones) ---- */
  .side {
    order: -1;
    position: sticky;
    top: 0;
    z-index: 5;
    margin: 0 -16px;
    padding: 8px 16px 12px;
    background: var(--page);
    box-shadow: 0 8px 18px -12px rgba(58, 42, 26, 0.35);
  }
  /* Phone, nothing picked yet: the names come first, the stage and the button appear after a tap. */
  .side.idle {
    display: none;
  }
  .view {
    height: 150px;
    border-radius: 18px;
    overflow: hidden;
    box-shadow: inset 0 0 0 1px var(--line), 0 1px 2px rgba(58, 42, 26, 0.06);
  }
  .bigini {
    height: 100%;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--pc) 16%, var(--surface-2));
  }
  .bigini i {
    width: 112px;
    height: 112px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--pc);
    color: var(--pc-ink);
    font: 700 44px/1 var(--font-serif);
    font-style: normal;
  }
  .act {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 10px;
  }
  .nameline {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }
  .nameline b {
    font: 700 18px/24px var(--font-serif);
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .nameline span,
  .small {
    font-size: 12px;
    line-height: 16px;
    color: var(--muted);
  }
  .small {
    margin: 0;
  }
  .go {
    min-height: 52px;
    font-size: 15px;
    overflow-wrap: anywhere;
  }
  .side :global(.notice) {
    margin-top: 8px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .field span {
    font: 700 11px/14px var(--font-sans);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .field input {
    min-height: 48px;
    padding: 0 12px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--surface);
    color: var(--ink);
    font: 500 16px/24px var(--font-sans);
  }
  .field input:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 1px;
  }

  /* ---- grid of tiles ---- */
  .grid {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }
  .tile {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    padding: 0;
    border: 0;
    border-radius: 16px;
    overflow: hidden;
    background:
      radial-gradient(ellipse 62% 18% at 50% 79%, color-mix(in srgb, var(--pc) 42%, transparent), transparent 72%),
      linear-gradient(180deg, color-mix(in srgb, var(--pc) 7%, var(--surface)), color-mix(in srgb, var(--pc) 20%, var(--surface-2)));
    box-shadow: inset 0 0 0 1px var(--line);
    color: var(--ink);
    cursor: pointer;
    transition:
      transform var(--dur-press) var(--ease-standard),
      box-shadow var(--dur-color) var(--ease-standard);
  }
  .tile:hover {
    transform: translateY(-2px);
  }
  .tile:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }
  .tile.sel {
    box-shadow: inset 0 0 0 3px var(--accent), var(--shadow-card);
    transform: translateY(-2px);
  }
  .pic {
    display: grid;
    place-items: end center;
    aspect-ratio: 3 / 3.4;
    padding-top: 6px;
  }
  .pic img {
    width: auto;
    height: 100%;
    max-width: 100%;
    object-fit: contain;
    object-position: bottom;
    image-rendering: pixelated;
  }
  .ini {
    align-self: center;
    width: 64px;
    height: 64px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--pc);
    color: var(--pc-ink);
    font: 700 24px/1 var(--font-serif);
    font-style: normal;
  }
  .plate {
    display: block;
    padding: 7px 6px 8px;
    border-top: 3px solid var(--pc);
    background: var(--surface);
    font: 700 13px/16px var(--font-sans);
    letter-spacing: 0.01em;
    text-align: center;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tile.sel .plate {
    background: var(--accent);
    border-top-color: var(--accent);
    color: var(--on-accent);
  }
  .add {
    background: var(--surface-2);
    box-shadow: inset 0 0 0 2px var(--line-strong);
  }
  .add .pic {
    place-items: center;
  }
  .plus {
    width: 56px;
    height: 56px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    border: 2px dashed var(--line-strong);
    color: var(--muted);
    font: 500 32px/1 var(--font-sans);
    font-style: normal;
  }
  .add .plate {
    border-top-color: var(--line-strong);
  }

  .foot {
    margin: 20px 0 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
    align-items: flex-start;
    font-size: 12px;
    line-height: 16px;
    color: var(--muted);
  }

  .go:disabled {
    background: var(--surface-2);
    border-color: var(--line-strong);
    color: var(--muted);
    transition: none;
  }

  @media (min-width: 700px) {
    .side.idle {
      display: block;
    }
    .fs {
      padding: 36px 24px 40px;
    }
    h1 {
      font-size: 40px;
      line-height: 44px;
    }
    .body {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 380px;
      gap: 28px;
      align-items: start;
    }
    .side {
      order: 0;
      top: 20px;
      margin: 0;
      padding: 0;
      background: none;
      box-shadow: none;
    }
    .view {
      height: min(480px, calc(100dvh - 300px));
      min-height: 320px;
      border-radius: 22px;
    }
    .grid {
      grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));
      gap: 14px;
    }
    .plate {
      font-size: 14px;
      padding: 9px 8px 10px;
    }
    .foot {
      flex-direction: row;
      gap: 14px;
      align-items: center;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .tile,
    .tile:hover,
    .tile.sel {
      transition: none;
      transform: none;
    }
  }
</style>
