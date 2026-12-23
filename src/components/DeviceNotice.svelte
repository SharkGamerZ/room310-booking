<script lang="ts" module>
  import { SvelteSet } from 'svelte/reactivity';

  /** Answered on this page already: hidden at once, also before the next week reply and after a layout change. */
  const answered = new SvelteSet<string>();
</script>

<script lang="ts">
  /**
   * "New device signed in as you", for the devices that were signed in before it (worker/device-notices.ts decides
   * who gets one). One at a time, newest first. "That wasn't me" signs that device out and says what to do next.
   */
  import { api, ApiError, type NewDevice } from '../lib/api';
  import { deviceNoticeText } from '../lib/device-notice';

  let { notices }: { notices: NewDevice[] } = $props();

  let open = $derived(notices.filter((notice) => !answered.has(notice.id)));
  let current = $derived(open[0] ?? null);
  let sending = $state(false);
  let error = $state('');
  let removed = $state(false);

  async function answer(notice: NewDevice, mine: boolean): Promise<void> {
    if (sending) return;
    sending = true;
    error = '';
    try {
      await api.answerNewDevice(notice.id, mine);
      answered.add(notice.id);
      removed = !mine;
    } catch (caught) {
      // Answered on another device of theirs in the meantime: nothing left to do here.
      if (caught instanceof ApiError && caught.status === 404) answered.add(notice.id);
      else error = caught instanceof Error ? caught.message : 'That did not work. Try again.';
    } finally {
      sending = false;
    }
  }
</script>

{#if removed}
  <div class="device-bar" role="status">
    <p>That device is signed out. Whoever used it knows the office code: tell the admin, a new code keeps them out.</p>
    <div class="answers"><button type="button" class="ui-btn" onclick={() => (removed = false)}>OK</button></div>
  </div>
{:else if current}
  {@const notice = current}
  <div class="device-bar" role="status">
    <p>
      {deviceNoticeText(notice)}
      {#if !notice.active}It has signed out since. Not you? Tell the admin.{/if}
      {#if open.length > 1}<span class="more">{open.length - 1} more after this one.</span>{/if}
      {#if error}<strong class="failed">{error}</strong>{/if}
    </p>
    <div class="answers">
      {#if notice.active}
        <button type="button" class="ui-btn" disabled={sending} onclick={() => void answer(notice, true)}>That was me</button>
        <button type="button" class="ui-btn primary" disabled={sending} onclick={() => void answer(notice, false)}>That wasn't me</button>
      {:else}
        <button type="button" class="ui-btn" disabled={sending} onclick={() => void answer(notice, true)}>OK</button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .device-bar {
    margin: 0 24px 12px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 10px;
    padding: 8px 8px 8px 14px;
    border-radius: 12px;
    background: var(--accent-soft);
    color: var(--accent-soft-ink);
    font-size: 14px;
    font-weight: 600;
    line-height: 18px;
  }
  p {
    flex: 1 1 220px;
    min-width: 0;
    margin: 0;
  }
  .more {
    font-weight: 500;
  }
  .failed {
    display: block;
  }
  .answers {
    display: flex;
    gap: 8px;
    margin-left: auto;
  }
  :global(.phone-notes) .device-bar {
    margin: 0 10px 6px;
  }
</style>
