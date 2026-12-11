<script lang="ts">
  /**
   * The "Your character" card of the You tab (task E4): one button that opens the editor.
   * Renders nothing while the SHOW_CHARACTER_EDITOR flag is off.
   */
  import { SHOW_CHARACTER_EDITOR } from '../../lib/features';
  import { openCharacterEditor } from '../../lib/characters/editor-open';
</script>

{#if SHOW_CHARACTER_EDITOR}
  <section class="entry" aria-label="Your character">
    <div class="text">
      <h3>Your character</h3>
      <p>Change the hair, clothes and colours the room draws for you.</p>
    </div>
    <button type="button" class="ui-btn primary" onclick={openCharacterEditor}>Edit my character</button>
  </section>
{/if}

<style>
  .entry {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin: 12px 0 0;
    padding: 14px 16px;
    border: 1px solid var(--line, #ccc);
    border-radius: 16px;
    background: var(--raised, #fff);
    color: var(--ink, #111);
  }
  .text {
    min-width: 0;
    flex: 1 1 200px;
  }
  h3 {
    margin: 0 0 2px;
    font: 650 15px/20px var(--font-sans, system-ui);
  }
  p {
    margin: 0;
    color: var(--muted, #666);
    font: 400 13px/18px var(--font-sans, system-ui);
  }
  .ui-btn {
    min-height: 44px;
  }
</style>
