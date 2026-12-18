<script lang="ts">
  /**
   * Section "History": every booking, cancellation, away mark, sign-in, edit and admin action, newest first, from the
   * append-only event log (worker/history.ts). It opens on the last 7 days, 25 rows at a time with "Show more", grouped
   * by day. Quick filters (person, kind group, range) are always in view; the rest sits under "More filters".
   * The server does the filtering and the paging; the sentences come from the server.
   */
  import { onMount } from 'svelte';
  import { historyRange } from '../../lib/admin-nav';
  import { addDays, mediumDate } from '../../lib/dates';
  import type { HistoryEvent } from '../../lib/history-text';
  import { admin, adminFetch, messageOf } from './store.svelte';

  type Page = {
    events: HistoryEvent[];
    total: number;
    page: number;
    pageSize: number;
    pages: number;
    subjects: Array<{ id: string; name: string }>;
    groups: Array<{ key: string; label: string }>;
    kinds: Array<{ kind: string; label: string; n: number }>;
    codeFailures: { join: number; admin: number; display: number; windowMinutes: number };
  };
  type RangeKey = 'today' | 'week' | 'month' | 'all' | 'custom';

  const PAGE_SIZE = 25;
  const RANGES: Array<{ key: Exclude<RangeKey, 'custom'>; label: string }> = [
    { key: 'today', label: 'Today' },
    { key: 'week', label: 'Last 7 days' },
    { key: 'month', label: 'Last 30 days' },
    { key: 'all', label: 'All time' }
  ];

  const today = admin.data?.today ?? '';
  let person = $state('');
  let actor = $state('');
  let kind = $state('');
  /** Which date the range means: when the change was made, or the day it is about. */
  let dateMode = $state<'logged' | 'booking'>('logged');
  let range = $state<RangeKey>('week');
  let from = $state(historyRange('week', today, addDays).from);
  let to = $state(historyRange('week', today, addDays).to);
  let moreOpen = $state(false);

  let events = $state<HistoryEvent[]>([]);
  let total = $state(0);
  let loaded = $state(0);
  let pages = $state(1);
  let meta = $state<Pick<Page, 'subjects' | 'groups' | 'kinds' | 'codeFailures'> | null>(null);
  let loading = $state(true);
  let error = $state('');
  let open = $state<string | null>(null);
  let requestId = 0;

  function query(page: number | null): string {
    const params = new URLSearchParams();
    if (person) params.set('person', person);
    if (actor) params.set('actor', actor);
    if (kind) params.set('action', kind);
    if (from) params.set(dateMode === 'logged' ? 'from' : 'dateFrom', from);
    if (to) params.set(dateMode === 'logged' ? 'to' : 'dateTo', to);
    if (page !== null) {
      params.set('page', String(page));
      params.set('pageSize', String(PAGE_SIZE));
    }
    const text = params.toString();
    return text ? `?${text}` : '';
  }

  const csvHref = $derived(`/api/admin/history.csv${query(null)}`);

  /** Page 1 replaces the list; a later page is added to its end. */
  async function load(page: number): Promise<void> {
    const mine = ++requestId;
    loading = true;
    error = '';
    try {
      const body = await adminFetch<Page>(`/api/admin/history${query(page)}`);
      if (mine !== requestId) return;
      const known = new Set(page === 1 ? [] : events.map((event) => event.id));
      events = page === 1 ? body.events : [...events, ...body.events.filter((event) => !known.has(event.id))];
      total = body.total;
      loaded = body.page;
      pages = body.pages;
      meta = { subjects: body.subjects, groups: body.groups, kinds: body.kinds ?? [], codeFailures: body.codeFailures };
    } catch (caught) {
      if (mine !== requestId) return;
      error = messageOf(caught);
    } finally {
      if (mine === requestId) loading = false;
    }
  }

  function apply(): void {
    open = null;
    void load(1);
  }

  function pickRange(next: Exclude<RangeKey, 'custom'>): void {
    range = next;
    const dates = historyRange(next, today, addDays);
    from = dates.from;
    to = dates.to;
    apply();
  }

  function customDates(): void {
    range = from === '' && to === '' ? 'all' : 'custom';
    apply();
  }

  function reset(): void {
    person = '';
    actor = '';
    kind = '';
    dateMode = 'logged';
    pickRange('week');
  }

  onMount(() => {
    void load(1);
  });

  const whenFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' });
  const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' });

  function dayOf(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso.slice(0, 10) : dayFormat.format(date);
  }

  function timeOf(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? '' : whenFormat.format(date);
  }

  /** Who did it, only when that is not the person it is about. */
  function byLine(event: HistoryEvent): string {
    const parts: string[] = [];
    // "admin ..." and "the app ..." sentences already say who did it.
    const named = event.personName === null && (event.actor === 'admin' || event.actor === 'system');
    if (!named && event.actorName && event.actorName !== event.personName) parts.push(`by ${event.actorName}`);
    if (event.device) parts.push(event.device);
    parts.push(event.kind);
    return parts.join(' · ');
  }

  function detailText(event: HistoryEvent): string {
    if (event.detail === null || event.detail === undefined) return '';
    return typeof event.detail === 'string' ? event.detail : JSON.stringify(event.detail, null, 2);
  }

  const days = $derived.by(() => {
    const groups: Array<{ day: string; items: HistoryEvent[] }> = [];
    for (const event of events) {
      const day = dayOf(event.at);
      const last = groups[groups.length - 1];
      if (last && last.day === day) last.items.push(event);
      else groups.push({ day, items: [event] });
    }
    return groups;
  });

  const activeCount = $derived([person, actor, kind].filter(Boolean).length + (range === 'week' ? 0 : 1));
  const wrong = $derived(meta ? meta.codeFailures.join + meta.codeFailures.admin + meta.codeFailures.display : 0);
</script>

<div class="adm-head">
  <div>
    <h2 class="adm-title">History</h2>
    <p class="adm-hint">Everything that happened, newest first: bookings, freed days, sign-ins, edits, pairings and admin actions. The log is never edited or deleted.</p>
  </div>
  <a class="button button-secondary" href={csvHref} download>Export CSV</a>
</div>

<div class="adm-stack">
  <section class="adm-card hs-filters" aria-label="Filters">
    <div class="hs-top">
      <label class="field hs-person">
        <span>Person</span>
        <select bind:value={person} onchange={apply}>
          <option value="">Everybody</option>
          {#each meta?.subjects ?? [] as subject (subject.id)}
            <option value={subject.id}>{subject.name}</option>
          {/each}
        </select>
      </label>
      <label class="field hs-person">
        <span>What happened</span>
        <select bind:value={kind} onchange={apply}>
          <option value="">Everything</option>
          <optgroup label="Groups">
            {#each meta?.groups ?? [] as group (group.key)}
              <option value={group.key}>{group.label}</option>
            {/each}
          </optgroup>
          <optgroup label="One kind">
            {#each meta?.kinds ?? [] as item (item.kind)}
              <option value={item.kind}>{item.label} ({item.n})</option>
            {/each}
          </optgroup>
        </select>
      </label>
      <div class="hs-ranges">
        <span class="hs-label" id="hs-range">When</span>
        <div class="adm-chips" role="group" aria-labelledby="hs-range">
          {#each RANGES as item (item.key)}
            <button type="button" class="adm-chip" aria-pressed={range === item.key} onclick={() => pickRange(item.key)}>{item.label}</button>
          {/each}
        </div>
      </div>
    </div>

    <details class="hs-more" bind:open={moreOpen}>
      <summary>
        More filters{activeCount > 0 ? ` (${activeCount} on)` : ''}
      </summary>
      <div class="adm-fields two hs-more-fields">
        <label class="field">
          <span>Done by</span>
          <select bind:value={actor} onchange={apply}>
            <option value="">Anybody</option>
            <option value="admin">Admin</option>
            <option value="system">The app</option>
            {#each meta?.subjects ?? [] as subject (subject.id)}
              <option value={subject.id}>{subject.name}</option>
            {/each}
          </select>
        </label>
        <label class="field">
          <span>Dates mean</span>
          <select bind:value={dateMode} onchange={() => (from || to) && apply()}>
            <option value="logged">When it was logged</option>
            <option value="booking">The day it is about</option>
          </select>
        </label>
        <div class="hs-dates">
          <label class="field">
            <span>From</span>
            <input type="date" bind:value={from} onchange={customDates} />
          </label>
          <label class="field">
            <span>To</span>
            <input type="date" bind:value={to} onchange={customDates} />
          </label>
        </div>
      </div>
      <button class="button button-secondary hs-reset" type="button" onclick={reset}>Back to the last 7 days</button>
    </details>

    {#if meta}
      <p class="hs-codes" class:bad={wrong > 0}>
        {wrong === 0
          ? `No wrong codes in the last ${meta.codeFailures.windowMinutes} minutes.`
          : `Wrong codes in the last ${meta.codeFailures.windowMinutes} minutes: office ${meta.codeFailures.join}, admin ${meta.codeFailures.admin}, display ${meta.codeFailures.display}. They are counted, never stored.`}
      </p>
    {/if}
  </section>

  {#if error}
    <p class="notice notice-error" role="alert">{error}</p>
  {/if}

  <section class="adm-card" aria-label="Events">
    {#if loading && events.length === 0}
      <p class="adm-empty">Loading…</p>
    {:else if total === 0 && !error}
      <p class="adm-empty">
        <strong>No events match.</strong>
        {range === 'all' && activeCount === 1 ? 'Nothing has been logged yet.' : 'Widen the dates or clear a filter.'}
        {#if activeCount > 0}<br /><button class="button button-secondary" type="button" onclick={reset}>Back to the last 7 days</button>{/if}
      </p>
    {:else}
      <p class="hs-count" aria-live="polite">
        Showing {events.length} of {total} event{total === 1 ? '' : 's'}{loading ? ' · loading' : ''}
      </p>
      {#each days as group (group.day)}
        <section class="hs-day" aria-label={mediumDate(group.day)}>
          <h3>{mediumDate(group.day)}{group.day === today ? ' · today' : ''}</h3>
          <ol class="hs-list">
            {#each group.items as event (event.id)}
              <li class="hs-row">
                <time class="hs-time adm-mono" datetime={event.at}>{timeOf(event.at)}</time>
                <div class="hs-body">
                  <p class="hs-text">{event.text}</p>
                  <p class="hs-meta">{byLine(event)}</p>
                  {#if open === event.id}
                    <pre class="hs-detail">{detailText(event)}</pre>
                  {/if}
                </div>
                {#if detailText(event)}
                  <button
                    class="hs-toggle"
                    type="button"
                    aria-expanded={open === event.id}
                    aria-label={open === event.id ? 'Hide details' : 'Show details'}
                    onclick={() => (open = open === event.id ? null : event.id)}>{open === event.id ? '⌃' : '⌄'}</button
                  >
                {/if}
              </li>
            {/each}
          </ol>
        </section>
      {/each}
      {#if loaded < pages}
        <button class="button button-secondary button-wide hs-load" type="button" disabled={loading} onclick={() => void load(loaded + 1)}>
          {loading ? 'Loading…' : `Show ${Math.min(PAGE_SIZE, total - events.length)} more`}
        </button>
      {:else if events.length > PAGE_SIZE}
        <p class="adm-meta hs-end">That is everything for these filters.</p>
      {/if}
    {/if}
  </section>
</div>

<style>
  .hs-filters {
    display: grid;
    gap: 14px;
  }

  .hs-top {
    display: grid;
    gap: 14px;
  }

  .hs-label {
    display: block;
    margin-bottom: 6px;
    color: var(--ink);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
  }

  .hs-person :global(select) {
    width: 100%;
  }

  .hs-more {
    border-top: 1px solid var(--line);
    padding-top: 4px;
  }

  .hs-more summary {
    display: flex;
    min-height: 44px;
    align-items: center;
    color: var(--accent);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }

  .hs-more-fields {
    margin: 4px 0 12px;
  }

  .hs-dates {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  .hs-codes {
    margin: 0;
    color: var(--muted);
    font-size: 13px;
    line-height: 18px;
  }

  .hs-codes.bad {
    color: var(--danger);
  }

  .hs-count {
    margin: 0 0 4px;
    color: var(--muted);
    font-size: 13px;
    line-height: 18px;
  }

  .hs-day h3 {
    margin: 16px 0 2px;
    font-size: 14px;
    font-weight: 650;
  }

  .hs-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-row {
    display: grid;
    grid-template-columns: 3.4rem minmax(0, 1fr) 44px;
    gap: 4px 10px;
    padding: 10px 0;
    border-top: 1px solid var(--line);
  }

  .hs-time {
    color: var(--muted);
    font-size: 13px;
    line-height: 20px;
  }

  .hs-body {
    min-width: 0;
  }

  .hs-text {
    margin: 0;
    font-size: 14px;
    line-height: 20px;
    overflow-wrap: anywhere;
  }

  .hs-meta {
    margin: 2px 0 0;
    color: var(--muted);
    font-size: 12.5px;
    line-height: 17px;
    overflow-wrap: anywhere;
  }

  .hs-toggle {
    display: inline-flex;
    width: 44px;
    height: 44px;
    align-items: center;
    justify-content: center;
    margin: -10px 0 -10px;
    padding: 0;
    background: none;
    border: 0;
    border-radius: 10px;
    color: var(--muted);
    font-size: 18px;
    cursor: pointer;
    grid-column: 3;
    grid-row: 1;
  }

  .hs-detail {
    margin: 0 0 6px;
    padding: 8px 10px;
    overflow-x: auto;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 8px;
    font-size: 12px;
    line-height: 17px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .hs-load {
    margin-top: 16px;
  }

  .hs-end {
    margin: 16px 0 0;
    text-align: center;
  }

  @media (min-width: 900px) {
    .hs-top {
      grid-template-columns: 240px 240px minmax(0, 1fr);
      align-items: start;
    }

    .hs-row {
      grid-template-columns: 4rem minmax(0, 1fr) 44px;
    }
  }
</style>
