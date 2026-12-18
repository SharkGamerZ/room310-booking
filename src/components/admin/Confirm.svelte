<script lang="ts">
  /** The one confirmation of the admin page: says what will happen, "Keep" comes first so Enter never destroys. */
  import Sheet from './Sheet.svelte';
  import { admin } from './store.svelte';
</script>

{#if admin.question}
  {@const question = admin.question}
  <Sheet title={question.title} narrow onclose={() => admin.answer(false)}>
    <p class="adm-line confirm-body">{question.body}</p>
    {#snippet footer()}
      <button class="button button-secondary" type="button" onclick={() => admin.answer(false)}>Keep it</button>
      <button
        class={question.danger ? 'button button-danger-solid' : 'button'}
        type="button"
        onclick={() => admin.answer(true)}>{question.confirm}</button
      >
    {/snippet}
  </Sheet>
{/if}

<style>
  .confirm-body {
    margin: 4px 0 0;
    color: var(--ink);
  }

  :global(.button-danger-solid) {
    background: var(--danger);
    border-color: var(--danger);
    color: var(--surface);
  }

  :global(.button-danger-solid:hover:not(:disabled)) {
    background: var(--danger);
    border-color: var(--danger);
    filter: brightness(0.92);
  }
</style>
