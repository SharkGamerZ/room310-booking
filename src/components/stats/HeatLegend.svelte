<script lang="ts">
  /** The heat ramp of the week map, from an empty room to every seat taken. */
  let { low = 'Empty', high = 'Full' }: { low?: string; high?: string } = $props();
</script>

<div class="legend" aria-hidden="true">
  <span>{low}</span>
  <i>{#each Array.from({ length: 11 }, (_, step) => step) as step}<b style:background={`var(--h${step})`}></b>{/each}</i>
  <span>{high}</span>
</div>

<style>
  .legend {
    display: flex;
    align-items: center;
    gap: 6px;
    font: 500 11.5px/14px var(--font-sans);
    color: var(--muted);
  }
  i {
    display: flex;
    flex: none;
    width: 120px;
    height: 10px;
    border-radius: 3px;
    overflow: hidden;
    box-shadow: inset 0 0 0 1px var(--h0-line);
  }
  b {
    flex: 1;
  }
</style>
