<script lang="ts">
  /**
   * Office presence (docs/presence.md): Pi pairings waiting for an approval, the approved Pis with a revoke button,
   * the diagnostics line of the last report, and per day who was seen and who was booked but not seen (a log:
   * nothing here releases a seat). A card of the Office section.
   */
  import { onDestroy, onMount } from 'svelte';
  import { mediumDate } from '../../lib/dates';
  import { formatHour } from '../../../worker/rules';
  import { admin, adminFetch, messageOf, type PresenceView } from './store.svelte';

  let view = $state<PresenceView | null>(null);
  let date = $state('');
  let error = $state('');
  let timer = 0;

  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' });
  const stamp = (iso: string): string => clock.format(new Date(iso));

  async function load(): Promise<void> {
    try {
      const body = await adminFetch<PresenceView>(`/api/admin/presence${date ? `?date=${date}` : ''}`);
      view = body;
      if (!date) date = body.date;
      error = '';
    } catch (caught) {
      error = messageOf(caught);
    }
  }

  async function act(url: string, done: string): Promise<void> {
    if (admin.busy) return;
    admin.busy = true;
    try {
      await adminFetch(url, { method: 'POST' });
      admin.say(done);
    } catch (caught) {
      error = messageOf(caught);
    } finally {
      admin.busy = false;
    }
    await Promise.all([load(), admin.loadPresence()]);
  }

  async function revoke(token: { id: string; deviceName: string }): Promise<void> {
    const yes = await admin.ask({
      title: `Revoke ${token.deviceName}?`,
      body: 'It stops reporting at once. To bring it back you pair it again and approve the new code.',
      confirm: 'Revoke access',
      danger: true
    });
    if (yes) await act(`/api/admin/presence/tokens/${token.id}/revoke`, 'Pi revoked.');
  }

  onMount(() => {
    void load();
    timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 20000);
  });
  onDestroy(() => window.clearInterval(timer));
</script>

<section class="adm-card" aria-labelledby="pc-title">
  <div class="adm-card-head">
    <div>
      <h3 id="pc-title">Office presence</h3>
      <p class="adm-sub">
        Opt-in. The Orange Pi on the office cable sees enrolled laptops and reports first and last seen per day. A log only:
        no seat is released because of it. Times are deleted after {view?.retentionDays ?? 90} days.
      </p>
    </div>
  </div>

  {#if error}<p class="notice notice-error" role="alert">{error}</p>{/if}

  {#if view && !view.available}
    <p class="adm-empty"><strong>Presence is off.</strong>{view.message ?? ''}</p>
  {:else if view}
    <p class="adm-note" class:warn={!view.diagnostics || view.diagnostics.stale}>
      {view.diagnostics ? view.diagnostics.text : 'No report from a Pi yet.'}
    </p>

    <h4 class="pc-sub">Waiting for approval</h4>
    {#if view.pairings.length === 0}
      <p class="adm-meta">Nothing waiting. A Pi that wants access shows a code in its log, and it appears here.</p>
    {:else}
      <ul class="adm-rows">
        {#each view.pairings as pairing (pairing.id)}
          <li class="adm-row">
            <div class="adm-who">
              <strong><code class="pc-code">{pairing.code}</code> {pairing.deviceName}</strong>
              <small>Asked at {stamp(pairing.createdAt)}</small>
            </div>
            <div class="adm-acts">
              <button class="button button-tiny" type="button" disabled={admin.busy} onclick={() => void act(`/api/admin/presence/pairings/${pairing.id}/approve`, 'Pi approved.')}>Approve</button>
              <button class="button button-tiny button-secondary" type="button" disabled={admin.busy} onclick={() => void act(`/api/admin/presence/pairings/${pairing.id}/reject`, 'Pairing refused.')}>Refuse</button>
            </div>
          </li>
        {/each}
      </ul>
      <p class="adm-meta">Approve only if the code is the one in the Pi log.</p>
    {/if}

    <h4 class="pc-sub">Pis with access</h4>
    {#if view.tokens.length === 0}
      <p class="adm-meta">None yet.</p>
    {:else}
      <ul class="adm-rows">
        {#each view.tokens as token (token.id)}
          <li class="adm-row">
            <div class="adm-who">
              <strong>{token.deviceName}</strong>
              <small>{token.revokedAt ? `Revoked ${stamp(token.revokedAt)}` : token.lastUsedAt ? `Last report ${stamp(token.lastUsedAt)}` : 'Never reported'}</small>
            </div>
            {#if !token.revokedAt}
              <button class="button button-tiny button-danger" type="button" disabled={admin.busy} onclick={() => void revoke(token)}>Revoke</button>
            {:else}
              <span class="adm-pill bad">Revoked</span>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}

    <h4 class="pc-sub">Who was seen</h4>
    <label class="field pc-date">
      <span>Day</span>
      <input type="date" bind:value={date} max={view.today} onchange={() => void load()} />
    </label>
    <p class="adm-line pc-line">
      {mediumDate(view.date)}: {view.seen.length} seen. {view.enrolled.length} {view.enrolled.length === 1 ? 'person has' : 'people have'} enrolled a laptop.
    </p>
    {#if view.seen.length > 0}
      <ul class="pc-seen">
        {#each view.seen as row (row.name)}
          <li class="adm-pill ok"><strong>{row.name}</strong> <span class="adm-mono">{row.first}{row.last !== row.first ? ` to ${row.last}` : ''}</span></li>
        {/each}
      </ul>
    {/if}

    <h4 class="pc-sub">Booked but not seen</h4>
    {#if view.notSeen.length === 0}
      <p class="adm-meta">Nobody{view.notEnrolled ? ' among the enrolled.' : '.'}{view.notEnrolled ? ` ${view.notEnrolled} booked ${view.notEnrolled === 1 ? 'person has' : 'people have'} no laptop enrolled.` : ''}</p>
    {:else}
      <ul class="adm-rows">
        {#each view.notSeen as row (row.name + row.seat)}
          <li class="adm-row">
            <div class="adm-who">
              <strong>{row.name}</strong>
              <small>Seat {row.seat}, {formatHour(row.from)} to {formatHour(row.to)}</small>
            </div>
          </li>
        {/each}
      </ul>
      {#if view.notEnrolled}<p class="adm-meta">{view.notEnrolled} more booked {view.notEnrolled === 1 ? 'person has' : 'people have'} no laptop enrolled.</p>{/if}
    {/if}
  {:else}
    <p class="adm-empty">Loading…</p>
  {/if}
</section>

<style>
  .pc-sub {
    margin: 20px 0 6px;
    font-size: 14px;
    font-weight: 650;
  }

  .pc-code {
    padding: 1px 6px;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 6px;
    font-family: var(--font-mono);
    font-weight: 700;
    letter-spacing: 0.08em;
  }

  .pc-date {
    max-width: 220px;
  }

  .pc-line {
    margin: 8px 0 8px;
  }

  .pc-seen {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .pc-seen li {
    min-height: 32px;
    gap: 8px;
    font-weight: 500;
  }
</style>
