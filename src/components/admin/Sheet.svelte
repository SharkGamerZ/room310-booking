<script lang="ts">
  /**
   * A modal sheet (bottom sheet on the phone, dialog on the desktop) on the native <dialog>: focus stays inside,
   * Esc closes, a tap on the dim area closes. The buttons of the action go in the `footer` snippet and stay in view.
   */
  import { onMount, type Snippet } from 'svelte';

  let {
    title,
    onclose,
    children,
    footer,
    narrow = false
  }: {
    title: string;
    onclose: () => void;
    children: Snippet;
    footer?: Snippet;
    narrow?: boolean;
  } = $props();

  let dialog: HTMLDialogElement;
  const titleId = `adm-sheet-${Math.random().toString(36).slice(2, 8)}`;

  onMount(() => {
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  });
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={dialog}
  class="adm-sheet"
  aria-labelledby={titleId}
  oncancel={(event) => {
    event.preventDefault();
    onclose();
  }}
  onclick={(event) => {
    if (event.target === dialog) onclose();
  }}
>
  <div class="adm-sheet-box" class:narrow>
    <div class="adm-sheet-top">
      <h2 id={titleId}>{title}</h2>
      <button class="adm-x" type="button" aria-label="Close" onclick={onclose}>×</button>
    </div>
    <div class="adm-sheet-body">{@render children()}</div>
    {#if footer}
      <div class="adm-sheet-foot">{@render footer()}</div>
    {/if}
  </div>
</dialog>
