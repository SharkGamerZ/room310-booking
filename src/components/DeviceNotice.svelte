<script lang="ts" module>
  import { SvelteSet } from 'svelte/reactivity';

  /** Answered on this page already: hidden at once, also before the next week reply and after a layout change. */
  const answered = new SvelteSet<string>();
</script>

<script lang="ts">
  /**
   * "New device signed in as you" (worker/device-notices.ts decides who gets one). One at a time; the one on screen
   * stays until it is answered, a newer one never slides in under the finger. A confirmed device can sign the other out
   * (just that one, or all unconfirmed ones after one question). Any other device gets one line for all of them, closed
   * with one OK, and is sent to the admin.
   */
  import { api, ApiError, type NewDevice } from '../lib/api';
  import { deviceNoticeText } from '../lib/device-notice';

  let { notices, onAnswered }: { notices: NewDevice[]; onAnswered: () => void } = $props();

  let open = $derived(notices.filter((notice) => !answered.has(notice.id)));
  let shown = $state.raw<NewDevice | null>(null);
  let current = $derived.by(() => {
    const same = open.find((notice) => notice.id === shown?.id);
    if (same) return same;
    // The one line of an unconfirmed device gets a new id with every sign-in: OK must close what is on screen, no more.
    if (shown && !shown.canRemove && !answered.has(shown.id) && open[0] && !open[0].canRemove) return shown;
    return open[0] ?? null;
  });
  $effect(() => {
    shown = current;
  });
  let sending = $state(false);
  let error = $state('');
  let removed = $state(0);
  /** "That wasn't me" was tapped and there is more than one unconfirmed device: which ones? */
  let asking = $state<string | null>(null);

  async function answer(notice: NewDevice, reply: { mine: boolean; all?: boolean }): Promise<void> {
    if (sending) return;
    sending = true;
    error = '';
    try {
      const result = await api.answerNewDevice(notice.id, notice.active ? reply : { ...reply, visits: true });
      if (reply.all) for (const entry of notices) if (entry.active) answered.add(entry.id);
      answered.add(notice.id);
      removed = reply.mine ? 0 : Math.max(1, result.removed);
      asking = null;
      onAnswered(); // the server sends at most 20: the next ones come with a fresh week
    } catch (caught) {
      // Answered on another device of theirs in the meantime: nothing left to do here.
      if (caught instanceof ApiError && caught.status === 404) answered.add(notice.id);
      else error = caught instanceof Error ? caught.message : 'That did not work. Try again.';
    } finally {
      sending = false;
    }
  }

  function notMine(notice: NewDevice): void {
    if (notice.total > 1) asking = notice.id;
    else void answer(notice, { mine: false });
  }
</script>

{#if removed > 0}
  <div class="device-bar" role="status">
    <p>{removed === 1 ? 'That device is' : `${removed} devices are`} signed out. Whoever used {removed === 1 ? 'it' : 'them'} knows the office code: tell the admin, a new code keeps them out.</p>
    <div class="answers"><button type="button" class="ui-btn" onclick={() => (removed = 0)}>OK</button></div>
  </div>
{:else if current}
  {@const notice = current}
  <div class="device-bar" role="status">
    {#if asking === notice.id}
      <p>
        {notice.total} devices signed in as you are not confirmed. Sign out all of them? Any of your own just signs in again.
        {#if error}<strong class="failed">{error}</strong>{/if}
      </p>
      <div class="answers">
        <button type="button" class="ui-btn" disabled={sending} onclick={() => void answer(notice, { mine: false })}>Only this one</button>
        <button type="button" class="ui-btn primary" disabled={sending} onclick={() => void answer(notice, { mine: false, all: true })}>All {notice.total}</button>
      </div>
    {:else}
      <p>
        {deviceNoticeText(notice)}
        {#if notice.active && notice.canRemove && notice.total > 1}<span class="more">{notice.total} devices are not confirmed.</span>{/if}
        {#if error}<strong class="failed">{error}</strong>{/if}
      </p>
      <div class="answers">
        {#if notice.active && notice.canRemove}
          <button type="button" class="ui-btn" disabled={sending} onclick={() => void answer(notice, { mine: true })}>That was me</button>
          <button type="button" class="ui-btn primary" disabled={sending} onclick={() => notMine(notice)}>That wasn't me</button>
        {:else}
          <button type="button" class="ui-btn" disabled={sending} onclick={() => void answer(notice, { mine: true })}>OK</button>
        {/if}
      </div>
    {/if}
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
