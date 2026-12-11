<script lang="ts">
  /**
   * The editor category tabs (task E1). A roving-tabindex tablist that scrolls
   * horizontally on phones, so thirteen categories never wrap into a wall of
   * chips. E2 and E4 only pass `selected` and `onSelect`.
   */
  import { tick } from 'svelte';
  import { EDITOR_CATEGORIES, type EditorCategoryId } from '../../lib/characters/editor-state';

  let {
    selected,
    onSelect,
    categories = EDITOR_CATEGORIES
  }: {
    selected: EditorCategoryId;
    onSelect: (id: EditorCategoryId) => void;
    categories?: typeof EDITOR_CATEGORIES;
  } = $props();

  let list = $state<HTMLDivElement | null>(null);

  async function choose(id: EditorCategoryId): Promise<void> {
    onSelect(id);
    await tick();
    list?.querySelector<HTMLElement>(`[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  function onKeydown(event: KeyboardEvent): void {
    const index = categories.findIndex((category) => category.id === selected);
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % categories.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + categories.length) % categories.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = categories.length - 1;
    else return;
    event.preventDefault();
    const id = categories[next].id;
    void choose(id);
    list?.querySelector<HTMLElement>(`[data-id="${id}"]`)?.focus();
  }
</script>

<div class="cat-tabs" role="tablist" aria-label="Character categories" tabindex="-1" bind:this={list} onkeydown={onKeydown}>
  {#each categories as category (category.id)}
    <button
      type="button"
      role="tab"
      id={`ce-tab-${category.id}`}
      data-id={category.id}
      aria-selected={selected === category.id}
      aria-controls="ce-panel"
      tabindex={selected === category.id ? 0 : -1}
      class:on={selected === category.id}
      onclick={() => void choose(category.id)}
    >
      {category.label}
    </button>
  {/each}
</div>

<style>
  .cat-tabs {
    display: flex;
    flex: none;
    gap: 4px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
    padding: 3px;
    margin: 0;
    border-radius: var(--r-md);
    background: var(--surface-2);
    scroll-snap-type: x proximity;
  }
  .cat-tabs::-webkit-scrollbar {
    display: none;
  }
  button {
    flex: none;
    min-height: 44px;
    padding: 0 14px;
    border: 1px solid transparent;
    border-radius: calc(var(--r-md) - 2px);
    background: transparent;
    color: var(--muted);
    font: 600 13px/18px var(--font-sans);
    white-space: nowrap;
    cursor: pointer;
    scroll-snap-align: center;
    transition:
      background-color var(--dur-color) var(--ease-standard),
      color var(--dur-color) var(--ease-standard);
  }
  button:hover {
    background: var(--surface);
    color: var(--ink);
  }
  button.on {
    background: var(--accent-soft);
    color: var(--accent-soft-ink);
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  button:focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: -3px;
  }
  @media (min-width: 900px) {
    .cat-tabs {
      flex-wrap: wrap;
      overflow-x: visible;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    button {
      transition: none;
    }
  }
</style>
