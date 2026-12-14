<script lang="ts">
  /**
   * One small account menu instead of loose Sign out, Admin and theme buttons.
   * Sign out asks once more inside the menu so a stray tap cannot lose the login.
   */
  import { tick } from 'svelte';
  import { theme } from '../lib/theme.svelte';

  let {
    name,
    showName = true,
    onSignOut,
    admin = true,
    items = []
  }: {
    name: string;
    showName?: boolean;
    onSignOut: () => void;
    /** Show the Admin link (not on phones: it is a desk job). */
    admin?: boolean;
    /** Extra actions above the theme switch: share, calendar, install, shortcuts. */
    items?: Array<{ label: string; run: () => void }>;
  } = $props();

  let open = $state(false);
  let confirmOut = $state(false);
  let root = $state<HTMLDivElement | null>(null);
  let button = $state<HTMLButtonElement | null>(null);
  let initial = $derived(name.trim().charAt(0).toUpperCase() || '?');

  async function toggle(): Promise<void> {
    open = !open;
    confirmOut = false;
    if (open) {
      await tick();
      root?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    }
  }

  function close(returnFocus = true): void {
    open = false;
    confirmOut = false;
    if (returnFocus) button?.focus();
  }

  function onKeydown(event: KeyboardEvent): void {
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const items = [...(root?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])];
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = (at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    }
  }

  function onWindowPointer(event: PointerEvent): void {
    if (open && root && !root.contains(event.target as Node)) close(false);
  }
</script>

<svelte:window onpointerdown={onWindowPointer} />

<div class="acct" bind:this={root} onkeydown={onKeydown} role="presentation">
  <button
    bind:this={button}
    class="who"
    type="button"
    aria-haspopup="menu"
    aria-expanded={open}
    aria-label={`Account menu, signed in as ${name}`}
    onclick={() => void toggle()}
  >
    <i aria-hidden="true">{initial}</i>
    {#if showName}<span>{name}</span>{/if}
  </button>
  {#if open}
    <div class="menu" role="menu" aria-label="Account">
      <p class="as">Signed in as <b>{name}</b></p>
      {#each items as item}
        <button class="mi" type="button" role="menuitem" onclick={() => { close(false); item.run(); }}>{item.label}</button>
      {/each}
      <button class="mi" type="button" role="menuitem" onclick={() => theme.toggle()}>
        {theme.scheme === 'dark' ? 'Light theme' : 'Dark theme'}
      </button>
      {#if admin}<a class="mi" role="menuitem" href="/admin">Admin</a>{/if}
      {#if !confirmOut}
        <button class="mi out" type="button" role="menuitem" onclick={() => (confirmOut = true)}>Sign out</button>
      {:else}
        <div class="sure" role="group" aria-label="Confirm sign out">
          <p>Sign out of this device? Your other devices stay signed in.</p>
          <div class="row">
            <button class="mi stay" type="button" role="menuitem" onclick={() => (confirmOut = false)}>Stay signed in</button>
            <button class="mi go" type="button" role="menuitem" onclick={onSignOut}>Sign out</button>
          </div>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .acct {
    position: relative;
    flex: none;
  }
  .who {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    max-width: 220px;
    padding: 0 8px 0 6px;
    border: 0;
    border-radius: 999px;
    background: none;
    color: var(--ink);
    font: 600 14px/18px var(--font-sans);
    cursor: pointer;
  }
  .who:hover,
  .who[aria-expanded='true'] {
    background: var(--surface-2);
  }
  .who i {
    width: 32px;
    height: 32px;
    flex: none;
    border-radius: 50%;
    background: var(--accent);
    color: var(--on-accent);
    display: grid;
    place-items: center;
    font: 700 15px/1 var(--font-serif);
  }
  .who span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .menu {
    position: absolute;
    top: calc(100% + 4px);
    right: 0;
    z-index: 40;
    width: min(300px, calc(100vw - 24px));
    padding: 6px;
    border-radius: var(--r-lg);
    background: var(--raised);
    box-shadow: var(--shadow-pop), inset 0 0 0 1px var(--card-edge);
  }
  .as {
    margin: 0;
    padding: 8px 12px 6px;
    font-size: 13px;
    line-height: 18px;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .as b {
    color: var(--ink);
  }
  .mi {
    display: flex;
    align-items: center;
    width: 100%;
    min-height: 44px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--r-md);
    background: none;
    color: var(--ink);
    font: 600 14px/20px var(--font-sans);
    text-align: left;
    text-decoration: none;
    cursor: pointer;
  }
  .mi:hover {
    background: var(--surface-2);
  }
  .out {
    color: var(--danger);
  }
  .sure {
    padding: 4px 6px 6px;
    border-top: 1px solid var(--line);
    margin-top: 4px;
  }
  .sure p {
    margin: 6px 6px 8px;
    font-size: 13px;
    line-height: 18px;
  }
  .row {
    display: flex;
    gap: 6px;
  }
  .row .mi {
    justify-content: center;
    text-align: center;
    flex: 1;
    border: 1px solid var(--line-strong);
  }
  .row .go {
    border-color: var(--danger);
    color: var(--danger);
  }
</style>
