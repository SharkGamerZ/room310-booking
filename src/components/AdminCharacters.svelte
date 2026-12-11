<script lang="ts">
  /**
   * Admin section "Character looks" (task E4, spec section 9): who has changed their character, with
   * Edit (the same editor as the app, saving through the admin endpoints), Reset to the repo default
   * and a short history with Restore. Renders nothing while the SHOW_CHARACTER_EDITOR flag is off.
   */
  import { onMount } from 'svelte';
  import type { Component } from 'svelte';
  import { SHOW_CHARACTER_EDITOR } from '../lib/features';
  import { LooksApiError, type AdminHistoryEntry, type AdminLookView } from '../lib/characters/api';
  import { looks } from '../lib/characters/store';

  type MountProps = {
    name: string;
    onClose: () => void;
    admin: { slug: string; name: string } | null;
  };

  let rows = $state<AdminLookView[]>([]);
  let defaultSlugs = $state<string[]>([]);
  let loading = $state(true);
  let message = $state('');
  let busy = $state(false);
  let confirming = $state<string | null>(null);
  let historyFor = $state<string | null>(null);
  let history = $state<AdminHistoryEntry[]>([]);
  let editing = $state<{ slug: string; name: string } | null>(null);
  let pickSlug = $state('');
  let Mount = $state<Component<MountProps> | null>(null);

  const editable = $derived(defaultSlugs.filter((slug) => !rows.some((row) => row.slug === slug)));

  function say(error: unknown): string {
    if (error instanceof LooksApiError && error.isSignedOut) return 'The admin session ended. Unlock the admin page again.';
    return error instanceof Error ? error.message : 'Something went wrong.';
  }

  async function load(): Promise<void> {
    loading = true;
    try {
      await looks.loadDefaults();
      const listing = await looks.api.adminList();
      rows = listing.looks;
      defaultSlugs = Object.keys(looks.effectiveLooks()).sort();
      message = '';
    } catch (error) {
      message = say(error);
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    if (SHOW_CHARACTER_EDITOR) void load();
  });

  function when(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Rome'
    }).format(date);
  }

  function who(updatedBy: string): string {
    return updatedBy.startsWith('admin') ? 'the admin' : updatedBy.startsWith('person:') ? 'the person' : updatedBy;
  }

  async function openEditor(slug: string): Promise<void> {
    if (!Mount) {
      try {
        Mount = (await import('./character/CharacterEditorMount.svelte')).default as unknown as Component<MountProps>;
      } catch {
        message = 'The editor could not load. Check the connection and try again.';
        return;
      }
    }
    editing = { slug, name: slug };
  }

  async function closeEditor(): Promise<void> {
    editing = null;
    await load();
  }

  async function reset(slug: string): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      await looks.api.adminReset(slug);
      confirming = null;
      message = `${slug} is back to the repo default.`;
      await load();
      if (historyFor === slug) await showHistory(slug, true);
    } catch (error) {
      message = say(error);
    } finally {
      busy = false;
    }
  }

  async function showHistory(slug: string, keepOpen = false): Promise<void> {
    if (historyFor === slug && !keepOpen) {
      historyFor = null;
      return;
    }
    try {
      history = (await looks.api.adminHistory(slug)).history;
      historyFor = slug;
    } catch (error) {
      message = say(error);
    }
  }

  async function restore(slug: string, entry: AdminHistoryEntry): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      await looks.api.adminRestore(slug, entry.id);
      message = `Put the look of ${when(entry.savedAt)} back for ${slug}.`;
      await load();
      await showHistory(slug, true);
    } catch (error) {
      message = say(error);
    } finally {
      busy = false;
    }
  }
</script>

{#if SHOW_CHARACTER_EDITOR}
  <section class="panel ac" aria-labelledby="admin-looks-title">
    <div class="ac-head">
      <h2 id="admin-looks-title">Character looks</h2>
      <p class="ac-copy">
        Looks people saved in the app. Edit one, or reset it to the repo default. A look is changed
        for everybody at once; the room picks it up within a few seconds.
      </p>
    </div>

    {#if message}
      <p class="ac-message" role="status">{message}</p>
    {/if}

    {#if loading && rows.length === 0}
      <p class="ac-empty">Loading…</p>
    {:else if rows.length === 0}
      <p class="ac-empty">Nobody has saved a look yet. Everyone uses the repo default.</p>
    {:else}
      <ul class="ac-list">
        {#each rows as row (row.slug)}
          <li class="ac-row">
            <div class="ac-who">
              <b>{row.slug}</b>
              <span class="ac-meta">saved by {who(row.updatedBy)} · {when(row.updatedAt)}{row.stale ? ' · the repo default changed since' : ''}</span>
            </div>
            <div class="ac-actions">
              <button type="button" class="button button-tiny button-secondary" disabled={busy} onclick={() => void openEditor(row.slug)}>Edit</button>
              <button type="button" class="button button-tiny button-secondary" disabled={busy} aria-expanded={historyFor === row.slug} onclick={() => void showHistory(row.slug)}>History</button>
              {#if confirming === row.slug}
                <button type="button" class="button button-tiny button-danger" disabled={busy} onclick={() => void reset(row.slug)}>Yes, reset</button>
                <button type="button" class="button button-tiny button-secondary" disabled={busy} onclick={() => (confirming = null)}>Keep</button>
              {:else}
                <button type="button" class="button button-tiny button-danger" disabled={busy} onclick={() => (confirming = row.slug)}>Reset</button>
              {/if}
            </div>
            {#if historyFor === row.slug}
              <ul class="ac-history" aria-label={`History of ${row.slug}`}>
                {#each history as entry (entry.id)}
                  <li>
                    <span>{when(entry.savedAt)} · {entry.reset ? 'reset to the default' : 'saved'} by {who(entry.savedBy)}</span>
                    {#if !entry.reset && entry.look}
                      <button type="button" class="button button-tiny button-secondary" disabled={busy} onclick={() => void restore(row.slug, entry)}>Restore</button>
                    {/if}
                  </li>
                {:else}
                  <li><span>No history.</span></li>
                {/each}
              </ul>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}

    {#if editable.length > 0}
      <div class="ac-add">
        <label for="ac-pick">Edit someone who has not saved a look</label>
        <div class="ac-add-row">
          <select id="ac-pick" bind:value={pickSlug} disabled={busy}>
            <option value="">Choose a character</option>
            {#each editable as slug (slug)}<option value={slug}>{slug}</option>{/each}
          </select>
          <button type="button" class="button button-secondary" disabled={busy || !pickSlug} onclick={() => void openEditor(pickSlug)}>Edit</button>
        </div>
      </div>
    {/if}
  </section>

  {#if editing && Mount}
    <Mount name={editing.name} admin={editing} onClose={() => void closeEditor()} />
  {/if}
{/if}

<style>
  .ac {
    min-width: 0;
    margin: 0;
    padding: 16px;
  }
  .ac-head {
    margin-bottom: 12px;
  }
  .ac-head h2 {
    margin: 0 0 2px;
  }
  .ac-copy,
  .ac-empty,
  .ac-message {
    max-width: 72ch;
    margin: 0 0 12px;
    color: var(--muted, #666);
    font-size: 14px;
    line-height: 20px;
  }
  .ac-message {
    color: var(--ink, #111);
  }
  .ac-list,
  .ac-history {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ac-row {
    display: grid;
    gap: 8px;
    padding: 12px 0;
    border-top: 1px solid var(--line, #ccc);
  }
  .ac-who {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .ac-meta {
    color: var(--muted, #666);
    font-size: 13px;
    line-height: 18px;
  }
  .ac-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .ac-history {
    display: grid;
    gap: 6px;
    padding: 8px 12px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--ink, #111) 5%, transparent);
  }
  .ac-history li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 13px;
    line-height: 18px;
  }
  .ac-add {
    display: grid;
    gap: 6px;
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--line, #ccc);
    font-size: 14px;
  }
  .ac-add-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .ac-add-row select {
    min-height: 44px;
    min-width: 200px;
    padding: 0 10px;
    border: 1px solid var(--line, #ccc);
    border-radius: 10px;
    background: var(--raised, #fff);
    color: var(--ink, #111);
    font: inherit;
  }
</style>
