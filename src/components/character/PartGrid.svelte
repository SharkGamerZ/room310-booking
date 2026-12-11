<script lang="ts">
  /**
   * The part grid (task E1): search, tag filter and one button per live part of
   * a category. Each card shows the part's picture from the thumbnail atlas
   * (task E3, `thumbs.png`); a part without a picture, or an atlas that did not
   * load, keeps the placeholder: the category icon plus the part name. Selected
   * is never colour-only: the card also carries a check mark and `aria-pressed`.
   */
  import { onMount } from 'svelte';
  import type { Category, SlimPart } from '../../lib/characters/types';
  import type { EditorCategoryId } from '../../lib/characters/editor-state';
  import { loadThumbAtlas, thumbStyle, type ThumbAtlas } from '../../lib/characters/thumbs';

  /** CSS pixels one picture is shown at (the atlas cell is 128 px with a 2 px art pixel, so one art pixel is one CSS pixel: even at 1x, 2x and 3x). */
  const THUMB = 64;

  let {
    parts,
    worn,
    category,
    onToggle,
    disabled = false
  }: {
    parts: SlimPart[];
    worn: ReadonlySet<string>;
    category: EditorCategoryId;
    onToggle: (part: SlimPart) => void;
    disabled?: boolean;
  } = $props();

  let atlas = $state<ThumbAtlas | null>(null);
  onMount(() => {
    let live = true;
    void loadThumbAtlas().then((loaded) => {
      if (live) atlas = loaded;
    });
    return () => {
      live = false;
    };
  });

  let query = $state('');
  let tag = $state<string | null>(null);

  // A new category starts a new search; picking a tag does not.
  $effect(() => {
    category;
    query = '';
    tag = null;
  });

  let allTags = $derived(
    [...new Set(parts.flatMap((part) => part.tags ?? []))].sort((a, b) => a.localeCompare(b))
  );
  let filtered = $derived.by(() => {
    const needle = query.trim().toLowerCase();
    return parts.filter((part) => {
      if (tag && !(part.tags ?? []).includes(tag)) return false;
      if (!needle) return true;
      return (
        part.name.toLowerCase().includes(needle) ||
        part.id.includes(needle) ||
        (part.tags ?? []).some((value) => value.includes(needle))
      );
    });
  });

  /** One line icon per category, 24x24, round 1.75 px strokes. */
  function icon(categoryName: Category): string[] {
    switch (categoryName) {
      case 'hair':
        return ['M5 20c0-7 2-12 7-12s7 5 7 12', 'M8 11c1-3 2.4-4 4-4s3 1 4 4'];
      case 'beard':
        return ['M5 7c0 8 3 13 7 13s7-5 7-13', 'M8 8v3M16 8v3M10 14h4'];
      case 'moustache':
        return ['M4 12c2-2 5-2 8 1 3-3 6-3 8-1-1 3-4 4-8 1-4 3-7 2-8-1z'];
      case 'top':
        return ['M8 5 4 8l2 4 2-1v8h8v-8l2 1 2-4-4-3-2 2h-4z'];
      case 'outer':
        return ['M9 4 5 7l-1 12h5l1-8h4l1 8h5L19 7l-4-3-3 2z'];
      case 'bottom':
        return ['M7 4h10l1 16h-5l-1-9-1 9H6z'];
      case 'shoes':
        return ['M4 15h8l3 3h5v2H4z', 'M4 15V9h3v6'];
      case 'eyewear':
        return ['M3 12h2m14 0h2', 'M6 10h4a2 2 0 0 1 0 4H6a2 2 0 0 1 0-4z', 'M14 10h4a2 2 0 0 1 0 4h-4a2 2 0 0 1 0-4z', 'M10 12h4'];
      case 'hat':
        return ['M4 15a8 8 0 0 1 16 0', 'M3 15h18', 'M8 15v2m8-2v2'];
      case 'headband':
        return ['M4 13a8 8 0 0 1 16 0', 'M4 13v2a8 8 0 0 0 16 0v-2'];
      case 'earring':
        return ['M12 3v8', 'M12 11a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'];
      case 'piercing':
        return ['M9 8a3 3 0 1 1 6 0v6a3 3 0 1 1-6 0z', 'M12 6v2'];
      case 'neck':
        return ['M5 5c0 6 3 10 7 10s7-4 7-10', 'M9 15l3 4 3-4'];
      case 'wrist':
        return ['M8 3h8v3H8zM7 6h10v12H7zM8 18h8v3H8z', 'M12 9v3l2 1'];
      case 'bag':
        return ['M6 8h12l1 12H5z', 'M9 8V6a3 3 0 0 1 6 0v2'];
      case 'belt':
        return ['M3 10h18v4H3z', 'M10 10h4v4h-4z'];
      case 'pin':
        return ['M12 3a6 6 0 1 0 0 12 6 6 0 0 0 0-12z', 'M12 6v6m-3-3h6'];
      case 'head':
        return ['M6 20c0-5-2-7-2-10a8 8 0 0 1 16 0c0 3-2 5-2 10', 'M9 11h.01M15 11h.01M9 15h6'];
      case 'tattoo':
        return ['M4 20 9 4l3 9 3-5 4 12z'];
      default:
        return ['M4 4h16v16H4z'];
    }
  }
</script>

<div class="tools">
  <label class="search">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </svg>
    <input type="search" placeholder="Search parts" aria-label="Search parts" bind:value={query} />
  </label>
  <p class="count" role="status">{filtered.length} {filtered.length === 1 ? 'part' : 'parts'}</p>
</div>

{#if allTags.length > 0}
  <div class="tags" role="group" aria-label="Filter by tag">
    <button type="button" class="tag" aria-pressed={tag === null} class:on={tag === null} onclick={() => (tag = null)}>All</button>
    {#each allTags as value (value)}
      <button type="button" class="tag" aria-pressed={tag === value} class:on={tag === value} onclick={() => (tag = tag === value ? null : value)}>
        {value}
      </button>
    {/each}
  </div>
{/if}

{#if filtered.length === 0}
  <p class="empty">No parts match. Try another word{#if tag} or the All tag{/if}.</p>
{:else}
  <ul class="grid">
    {#each filtered as part (part.id)}
      {@const on = worn.has(part.id)}
      {@const picture = thumbStyle(atlas, part.id, THUMB)}
      <li>
        <button
          type="button"
          class="part"
          class:on
          aria-pressed={on}
          {disabled}
          onclick={() => onToggle(part)}
        >
          <span class="thumb" aria-hidden="true">
            {#if picture}
              <span class="art" style={picture}></span>
            {:else}
              <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                {#each icon(part.category) as path}
                  <path d={path} />
                {/each}
              </svg>
            {/if}
            {#if on}
              <span class="check">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                  <path d="m5 12 4 5L19 7" />
                </svg>
              </span>
            {/if}
          </span>
          <span class="name">{part.name}</span>
          {#if part.options}
            <span class="opts">{Object.keys(part.options).join(' · ')}</span>
          {/if}
        </button>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .tools {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
  }
  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1;
    min-width: 0;
    min-height: 44px;
    padding: 0 12px;
    background: var(--surface);
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    color: var(--muted);
  }
  .search:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 1px var(--accent);
  }
  .search input {
    min-width: 0;
    flex: 1;
    min-height: 42px;
    padding: 0;
    background: none;
    border: 0;
    color: var(--ink);
    font: 400 15px/22px var(--font-sans);
    outline: none;
  }
  .search input::placeholder {
    color: var(--muted);
  }
  .count {
    flex: none;
    margin: 0;
    color: var(--muted);
    font: 500 12px/16px var(--font-sans);
    white-space: nowrap;
  }
  .tags {
    display: flex;
    gap: 6px;
    overflow-x: auto;
    scrollbar-width: none;
    margin-bottom: 8px;
    padding-bottom: 2px;
  }
  .tags::-webkit-scrollbar {
    display: none;
  }
  .tag {
    flex: none;
    min-height: 44px;
    padding: 0 12px;
    border: 1px solid var(--line-strong);
    border-radius: 999px;
    background: var(--surface);
    color: var(--muted);
    font: 600 12px/16px var(--font-sans);
    cursor: pointer;
  }
  .tag:hover {
    border-color: var(--accent);
    color: var(--ink);
  }
  .tag.on {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent-soft-ink);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .part {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    width: 100%;
    min-height: 124px;
    padding: 8px 6px 7px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--surface);
    color: var(--ink);
    cursor: pointer;
    text-align: center;
    transition:
      border-color var(--dur-color) var(--ease-standard),
      background-color var(--dur-color) var(--ease-standard);
  }
  .part:hover:not(:disabled) {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .part:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .part.on {
    border-color: var(--accent);
    background: var(--accent-soft);
    box-shadow: inset 0 0 0 1px var(--accent);
  }
  .thumb {
    position: relative;
    display: grid;
    place-items: center;
    width: 64px;
    height: 64px;
    border-radius: 10px;
    background: var(--surface-2);
    color: var(--muted);
  }
  /* The atlas cell, cut out as a background at the size the atlas was drawn for; the art pixels stay square. */
  .art {
    width: 64px;
    height: 64px;
    border-radius: 10px;
    background-repeat: no-repeat;
    image-rendering: pixelated;
  }
  .part.on .thumb {
    background: var(--surface);
    color: var(--accent-soft-ink);
  }
  .check {
    position: absolute;
    right: -4px;
    bottom: -4px;
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: 0 0 0 2px var(--surface);
  }
  .name {
    font: 600 12px/15px var(--font-sans);
    overflow-wrap: anywhere;
  }
  .opts {
    font: 500 10px/12px var(--font-sans);
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .empty {
    margin: 16px 0;
    color: var(--muted);
    font-size: 14px;
    line-height: 20px;
  }
  @media (prefers-reduced-motion: reduce) {
    .part {
      transition: none;
    }
  }
</style>
