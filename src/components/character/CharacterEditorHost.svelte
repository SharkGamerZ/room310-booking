<script lang="ts">
  /**
   * Where Main.svelte shows "Edit my character" (task E4). This file is tiny and always loaded; the
   * editor, the 3D preview and the colour picker come from CharacterEditorMount.svelte, fetched the
   * first time the editor opens. Renders nothing while the SHOW_CHARACTER_EDITOR flag is off.
   */
  import { onMount } from 'svelte';
  import type { Component } from 'svelte';
  import { SHOW_CHARACTER_EDITOR } from '../../lib/features';
  import { characterEditorOpen, takeOpenAfterJoin } from '../../lib/characters/editor-open';

  let { name }: { name: string } = $props();

  type MountProps = { name: string; onClose: () => void };
  let Mount = $state<Component<MountProps> | null>(null);
  let failed = $state(false);

  onMount(() => {
    // Added a character on the sign-in screen: the editor is the first thing they see.
    if (SHOW_CHARACTER_EDITOR && takeOpenAfterJoin()) characterEditorOpen.set(true);
  });

  $effect(() => {
    if (!SHOW_CHARACTER_EDITOR || !$characterEditorOpen || Mount) return;
    failed = false;
    import('./CharacterEditorMount.svelte')
      .then((module) => (Mount = module.default as unknown as Component<MountProps>))
      .catch((error) => {
        console.error('character editor failed to load', error);
        failed = true;
      });
  });

  function close(): void {
    characterEditorOpen.set(false);
  }
</script>

{#if SHOW_CHARACTER_EDITOR && $characterEditorOpen}
  {#if Mount}
    <Mount {name} onClose={close} />
  {:else}
    <div class="host-scrim" role="dialog" aria-modal="true" aria-label="Edit my character">
      <div class="host-card">
        {#if failed}
          <p>The editor could not load. Check the connection and try again.</p>
          <button type="button" class="ui-btn" onclick={close}>Close</button>
        {:else}
          <p aria-live="polite">Loading the editor…</p>
        {/if}
      </div>
    </div>
  {/if}
{/if}

<style>
  .host-scrim {
    position: fixed;
    inset: 0;
    z-index: 60;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--ink, #111) 45%, transparent);
  }
  .host-card {
    display: grid;
    gap: 12px;
    justify-items: center;
    padding: 20px 24px;
    border: 1px solid var(--line, #ccc);
    border-radius: 16px;
    background: var(--raised, #fff);
    color: var(--ink, #111);
    font: 500 14px/20px var(--font-sans, system-ui);
  }
  .host-card p {
    margin: 0;
  }
</style>
