<script lang="ts">
  /**
   * Mounts the character editor in the app (task E4). Loads what the editor needs (the slim parts
   * index, the repo defaults, "my look" from the looks store), wires the E1 editor to the store and
   * fills its two snippets with the E2 pieces: the 3D preview and the colour area.
   *
   * Two modes. Normal: the signed-in person edits their own look (`looks.saveMine` and friends).
   * Admin (`admin` prop): the office manager edits or resets anybody's look through the admin
   * endpoints; the editor does not know the difference.
   *
   * This file and everything it imports load lazily, from CharacterEditorHost.svelte.
   */
  import { onMount } from 'svelte';
  import CharacterEditor, { type PickerArgs, type PreviewArgs } from './CharacterEditor.svelte';
  import CharacterColors from './CharacterColors.svelte';
  import CharacterPreview from './CharacterPreview.svelte';
  import { LooksApiError } from '../../lib/characters/api';
  import { looks, toStoredLook, type ResetResult, type SaveResult } from '../../lib/characters/store';
  import { startingLook } from '../../lib/characters/starter-look';
  import type { Look, SlimIndex } from '../../lib/characters/types';

  let {
    name,
    onClose,
    admin = null
  }: {
    /** The person's sign-in name (looks need one). */
    name: string;
    onClose: () => void;
    /** Edit this slug as the admin instead of my own look. */
    admin?: { slug: string; name: string } | null;
  } = $props();

  interface Ready {
    index: SlimIndex;
    repoDefault: Look;
    saved: Look | null;
    stale: boolean;
    saveMine: (look: Look, options?: { overwrite?: boolean }) => Promise<SaveResult>;
    resetMine: () => Promise<ResetResult>;
    adoptConflict: (() => void) | null;
  }

  let ready = $state.raw<Ready | null>(null);
  let problem = $state('');
  let attempt = $state(0);

  async function fetchIndex(): Promise<SlimIndex> {
    const response = await fetch('/room3d/habbo/parts/index.slim.json', { credentials: 'same-origin' });
    if (!response.ok) throw new Error('The parts list could not be loaded.');
    return (await response.json()) as SlimIndex;
  }

  function adminFailure(error: unknown): { ok: false; kind: 'invalid'; errors: LooksApiError['errors']; message: string } | { ok: false; kind: 'rate_limited' | 'offline' | 'signed_out' | 'error'; message: string } {
    if (error instanceof LooksApiError) {
      if (error.isInvalidLook) return { ok: false, kind: 'invalid', errors: error.errors, message: error.message };
      if (error.isRateLimited) return { ok: false, kind: 'rate_limited', message: error.message };
      if (error.isOffline) return { ok: false, kind: 'offline', message: error.message };
      if (error.isSignedOut) return { ok: false, kind: 'signed_out', message: 'The admin session ended. Unlock the admin page again.' };
      return { ok: false, kind: 'error', message: error.message };
    }
    return { ok: false, kind: 'error', message: error instanceof Error ? error.message : 'Something went wrong.' };
  }

  async function loadOwn(index: SlimIndex): Promise<Ready> {
    const me = await looks.loadMe();
    if (!me) throw new Error('Your character could not be loaded. Check the connection and try again.');
    const defaults = looks.effectiveLooks();
    return {
      index,
      repoDefault: me.default ?? startingLook(defaults, index, me.slug, name),
      saved: me.override,
      stale: looks.isStale(),
      saveMine: (look, options) => looks.saveMine(look, options),
      resetMine: () => looks.resetMine(),
      adoptConflict: () => looks.adoptConflict()
    };
  }

  async function loadAdmin(index: SlimIndex, target: { slug: string; name: string }): Promise<Ready> {
    const listing = await looks.api.adminList();
    const row = listing.looks.find((entry) => entry.slug === target.slug) ?? null;
    const defaults = looks.effectiveLooks();
    const repoDefault = startingLook(defaults, index, target.slug, target.name);
    return {
      index,
      repoDefault,
      saved: row?.look ?? null,
      stale: row?.stale ?? false,
      saveMine: async (look) => {
        try {
          const saved = await looks.api.adminSave(target.slug, toStoredLook(look));
          return { ok: true, slug: saved.slug, look: saved.look, rev: saved.rev };
        } catch (error) {
          return adminFailure(error);
        }
      },
      resetMine: async () => {
        try {
          const reset = await looks.api.adminReset(target.slug);
          return { ok: true, slug: reset.slug, look: reset.default };
        } catch (error) {
          const failure = adminFailure(error);
          return failure.kind === 'invalid' ? { ok: false, kind: 'error', message: failure.message } : failure;
        }
      },
      adoptConflict: null
    };
  }

  async function load(): Promise<void> {
    ready = null;
    problem = '';
    try {
      const [index] = await Promise.all([fetchIndex(), looks.loadDefaults()]);
      ready = admin ? await loadAdmin(index, admin) : await loadOwn(index);
    } catch (error) {
      problem = error instanceof Error ? error.message : 'The editor could not be loaded.';
    }
  }

  // The editor puts the preview beside the parts from 900 px; below that the slot is a short strip
  // above the tabs, too small for the turn, pose and pixel buttons: there only the picture shows.
  let wide = $state(typeof matchMedia !== 'undefined' && matchMedia('(min-width: 900px)').matches);

  onMount(() => {
    const query = matchMedia('(min-width: 900px)');
    const sync = (): void => {
      wide = query.matches;
    };
    query.addEventListener('change', sync);
    void load();
    return () => query.removeEventListener('change', sync);
  });

  function retry(): void {
    attempt += 1;
    void load();
  }
</script>

{#snippet previewSnippet(args: PreviewArgs)}
  <div class="pv" class:strip={!wide}>
    <CharacterPreview look={args.look} showControls={wide} height={wide ? undefined : '100%'} class={wide ? '' : 'strip-preview'} />
    {#if wide}<p class="pv-note">The 3D style shows the classic look.</p>{/if}
  </div>
{/snippet}

{#snippet pickerSnippet(args: PickerArgs)}
  {#if ready}
    <CharacterColors look={args.look} part={args.part} slot={args.slot} update={args.update} index={ready.index} />
    {#if !wide}<p class="pv-note">The 3D style shows the classic look.</p>{/if}
  {/if}
{/snippet}

{#if ready}
  <CharacterEditor
    index={ready.index}
    repoDefault={ready.repoDefault}
    saved={ready.saved}
    stale={ready.stale}
    saveMine={ready.saveMine}
    resetMine={ready.resetMine}
    adoptConflict={ready.adoptConflict}
    onClose={onClose}
    preview={previewSnippet}
    colorPicker={pickerSnippet}
  />
{:else}
  <div class="mount-scrim" role="dialog" aria-modal="true" aria-label={admin ? `Edit ${admin.name}` : 'Edit my character'}>
    <div class="mount-card">
      {#if problem}
        <p role="alert">{problem}</p>
        <div class="mount-actions">
          <button type="button" class="ui-btn primary" onclick={retry} data-attempt={attempt}>Try again</button>
          <button type="button" class="ui-btn" onclick={onClose}>Close</button>
        </div>
      {:else}
        <p aria-live="polite">Loading the character…</p>
      {/if}
    </div>
  </div>
{/if}

<style>
  .pv {
    display: grid;
    gap: 6px;
    width: 100%;
    min-width: 0;
  }
  .pv.strip {
    align-self: stretch;
    height: 100%;
  }
  .pv.strip :global(.strip-preview .frame) {
    min-height: 0;
    border: 0;
    border-radius: 0;
  }
  .pv-note {
    margin: 0;
    padding: 0 4px;
    color: var(--muted, #666);
    font: 400 12px/16px var(--font-sans, system-ui);
    text-align: center;
  }
  .mount-scrim {
    position: fixed;
    inset: 0;
    z-index: 60;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--ink, #111) 45%, transparent);
  }
  .mount-card {
    display: grid;
    gap: 12px;
    max-width: min(420px, calc(100vw - 32px));
    padding: 20px 24px;
    border: 1px solid var(--line, #ccc);
    border-radius: 16px;
    background: var(--raised, #fff);
    color: var(--ink, #111);
    font: 500 14px/20px var(--font-sans, system-ui);
  }
  .mount-card p {
    margin: 0;
  }
  .mount-actions {
    display: flex;
    gap: 8px;
  }
</style>
