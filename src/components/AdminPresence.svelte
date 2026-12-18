<script lang="ts">
  /**
   * Admin section "Office presence" (docs/presence.md): Pi pairings waiting for an approval, the approved Pis with
   * a revoke button, the diagnostics line of the last report, and per day who was seen and who was booked but not
   * seen (a log: nothing here releases a seat).
   */
  import { onDestroy, onMount } from 'svelte';
  import { mediumDate } from '../lib/dates';
  import { formatHour } from '../../worker/rules';

  interface View {
    available: boolean;
    message?: string;
    date: string;
    today: string;
    pairings: Array<{ id: string; code: string; deviceName: string; createdAt: string; expiresAt: string }>;
    tokens: Array<{ id: string; deviceName: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null }>;
    diagnostics: { text: string; at: string; stale: boolean } | null;
    enrolled: Array<{ name: string; laptops: number }>;
    seen: Array<{ name: string; first: string; last: string }>;
    notSeen: Array<{ name: string; seat: number; from: number; to: number }>;
    notEnrolled: number;
    retentionDays: number;
  }

  let view = $state<View | null>(null);
  let date = $state('');
  let error = $state('');
  let busy = $state(false);
  let timer = 0;

  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' });
  const stamp = (iso: string): string => clock.format(new Date(iso));

  async function load(): Promise<void> {
    try {
      const response = await fetch(`/api/admin/presence${date ? `?date=${date}` : ''}`, { credentials: 'same-origin' });
      if (response.status === 401) throw new Error('The admin session ended. Unlock the admin page again.');
      const body = (await response.json()) as View;
      if (!response.ok) throw new Error('The presence data could not be loaded.');
      view = body;
      if (!date) date = body.date;
      error = '';
    } catch (caught) {
      error = caught instanceof Error ? caught.message : 'The presence data could not be loaded.';
    }
  }

  async function act(url: string): Promise<void> {
    busy = true;
    try {
      const response = await fetch(url, { method: 'POST', credentials: 'same-origin' });
      if (!response.ok) error = ((await response.json().catch(() => ({}))) as { message?: string }).message ?? 'That did not work.';
      await load();
    } finally {
      busy = false;
    }
  }

  onMount(() => {
    void load();
    timer = window.setInterval(() => void load(), 20000);
  });
  onDestroy(() => window.clearInterval(timer));
</script>

<section class="panel admin-section ap" aria-labelledby="admin-presence-title">
  <div class="admin-section-head">
    <h2 id="admin-presence-title">Office presence</h2>
    <p class="admin-copy">
      Opt-in. The Orange Pi on the office cable sees enrolled laptops and reports first and last seen per day. A log only: no
      seat is released because of it. Times are deleted after {view?.retentionDays ?? 90} days.
    </p>
  </div>

  {#if error}<p class="ap-line" role="alert">{error}</p>{/if}

  {#if view && !view.available}
    <p class="ap-line">Presence is off. {view.message ?? ''}</p>
  {:else if view}
    {#if view.diagnostics}
      <p class="ap-diag" class:stale={view.diagnostics.stale}>{view.diagnostics.text}</p>
    {:else}
      <p class="ap-diag stale">No report from a Pi yet.</p>
    {/if}

    <h3>Pairings waiting</h3>
    {#if view.pairings.length === 0}
      <p class="ap-line">None. A Pi that wants access shows a code in its log: it appears here.</p>
    {:else}
      <ul class="ap-list">
        {#each view.pairings as pairing (pairing.id)}
          <li>
            <span><code>{pairing.code}</code> {pairing.deviceName} <small>asked at {stamp(pairing.createdAt)}</small></span>
            <span class="ap-act">
              <button class="button" type="button" disabled={busy} onclick={() => void act(`/api/admin/presence/pairings/${pairing.id}/approve`)}>Approve</button>
              <button class="button button-secondary" type="button" disabled={busy} onclick={() => void act(`/api/admin/presence/pairings/${pairing.id}/reject`)}>Refuse</button>
            </span>
          </li>
        {/each}
      </ul>
      <p class="ap-line">Approve only if the code is the one in the Pi log.</p>
    {/if}

    <h3>Pis with access</h3>
    {#if view.tokens.length === 0}
      <p class="ap-line">None.</p>
    {:else}
      <ul class="ap-list">
        {#each view.tokens as token (token.id)}
          <li>
            <span>
              {token.deviceName}
              <small>
                {token.revokedAt ? `revoked ${stamp(token.revokedAt)}` : token.lastUsedAt ? `last report ${stamp(token.lastUsedAt)}` : 'never reported'}
              </small>
            </span>
            {#if !token.revokedAt}
              <button class="button button-danger" type="button" disabled={busy} onclick={() => void act(`/api/admin/presence/tokens/${token.id}/revoke`)}>Revoke</button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}

    <h3>Day</h3>
    <label class="field ap-date">
      <span>Date</span>
      <input type="date" bind:value={date} max={view.today} onchange={() => void load()} />
    </label>
    <p class="ap-line">
      {mediumDate(view.date)}: {view.seen.length} seen{view.seen.length ? ` (${view.seen.map((row) => `${row.name} ${row.first}–${row.last}`).join(', ')})` : ''}.
      {view.enrolled.length} {view.enrolled.length === 1 ? 'person has' : 'people have'} enrolled a laptop.
    </p>
    <h4>Booked but not seen</h4>
    {#if view.notSeen.length === 0}
      <p class="ap-line">Nobody{view.notEnrolled ? '' : '.'}{view.notEnrolled ? ` among the enrolled. ${view.notEnrolled} booked ${view.notEnrolled === 1 ? 'person has' : 'people have'} no laptop enrolled.` : ''}</p>
    {:else}
      <ul class="ap-list">
        {#each view.notSeen as row}
          <li><span>{row.name} <small>seat {row.seat}, {formatHour(row.from)} to {formatHour(row.to)}</small></span></li>
        {/each}
      </ul>
      {#if view.notEnrolled}<p class="ap-line">{view.notEnrolled} more booked {view.notEnrolled === 1 ? 'person has' : 'people have'} no laptop enrolled.</p>{/if}
    {/if}
  {:else}
    <p class="ap-line">Loading…</p>
  {/if}
</section>

<style>
  .ap {
    min-width: 0;
    margin: 0;
    padding: 16px;
  }
  h3 {
    margin: 16px 0 6px;
    font: 650 15px/20px var(--font-sans);
  }
  h4 {
    margin: 12px 0 4px;
    font: 650 14px/20px var(--font-sans);
  }
  .ap-line {
    margin: 0 0 8px;
    max-width: 72ch;
    color: var(--muted, #666);
    font-size: 14px;
    line-height: 20px;
  }
  .ap-diag {
    margin: 0 0 4px;
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--surface-2);
    font-size: 14px;
    font-variant-numeric: tabular-nums;
  }
  .ap-diag.stale {
    color: var(--muted, #666);
  }
  .ap-list {
    list-style: none;
    margin: 0 0 8px;
    padding: 0;
  }
  .ap-list li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    min-height: 48px;
    border-top: 1px solid var(--line);
    font-size: 14px;
  }
  .ap-list li:first-child {
    border-top: 0;
  }
  .ap-act {
    display: flex;
    gap: 8px;
  }
  small {
    color: var(--muted, #666);
  }
  code {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-weight: 700;
    letter-spacing: 0.08em;
  }
  .ap-date {
    max-width: 220px;
  }
</style>
