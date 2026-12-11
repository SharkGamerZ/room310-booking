<script lang="ts">
  /** One card of the Stats tab: a small caps title, an optional right-hand note, a one-line headline, then the chart. */
  import type { Snippet } from 'svelte';

  let {
    title,
    note = '',
    headline = '',
    children
  }: {
    title: string;
    note?: string;
    headline?: string;
    children: Snippet;
  } = $props();
</script>

<section class="sc" aria-label={title}>
  <header>
    <h3>{title}</h3>
    {#if note}<span>{note}</span>{/if}
  </header>
  {#if headline}<p class="lead">{headline}</p>{/if}
  {@render children()}
</section>

<style>
  .sc {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    padding: 12px 12px 12px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--surface);
  }
  header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }
  h3 {
    margin: 0;
    font: 700 11px/14px var(--font-sans);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
  }
  header span {
    font: 500 12px/16px var(--font-sans);
    color: var(--muted);
    text-align: right;
  }
  .lead {
    margin: 0;
    font: 600 14px/19px var(--font-sans);
    color: var(--ink);
  }
</style>
