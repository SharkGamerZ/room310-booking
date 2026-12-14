<script lang="ts">
  /**
   * Admin section "History": every booking, cancellation, away mark, sign-in, edit and admin action,
   * newest first, from the append-only event log (worker/history.ts). Filter by person, kind, date;
   * page through; export the filtered list as CSV. The sentences come from the server.
   */
  import { onMount } from 'svelte';
  import { mediumDate } from '../lib/dates';
  import type { HistoryEvent } from '../lib/history-text';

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

  const PAGE_SIZE = 100;

  let person = $state('');
  let actor = $state('');
  let kind = $state('');
  /** Which date the range below means: when the change was made, or the day it is about. */
  let dateMode = $state<'logged' | 'booking'>('logged');
  let from = $state('');
  let to = $state('');
  let page = $state(1);
  let data = $state<Page | null>(null);
  let subjects = $state<Array<{ id: string; name: string }>>([]);
  let groups = $state<Array<{ key: string; label: string }>>([]);
  let kinds = $state<Array<{ kind: string; label: string; n: number }>>([]);
  let loading = $state(true);
  let error = $state('');
  let open = $state<string | null>(null);
  let requestId = 0;

  function query(withPage: boolean): string {
    const params = new URLSearchParams();
    if (person) params.set('person', person);
    if (actor) params.set('actor', actor);
    if (kind) params.set('action', kind);
    if (from) params.set(dateMode === 'logged' ? 'from' : 'dateFrom', from);
    if (to) params.set(dateMode === 'logged' ? 'to' : 'dateTo', to);
    if (withPage) {
      params.set('page', String(page));
      params.set('pageSize', String(PAGE_SIZE));
    }
    const text = params.toString();
    return text ? `?${text}` : '';
  }

  const csvHref = $derived(`/api/admin/history.csv${query(false)}`);

  async function load(): Promise<void> {
    const mine = ++requestId;
    loading = true;
    error = '';
    try {
      const response = await fetch(`/api/admin/history${query(true)}`, { credentials: 'same-origin' });
      if (response.status === 401) throw new Error('The admin session ended. Unlock the admin page again.');
      const body = (await response.json()) as Page & { message?: string };
      if (!response.ok) throw new Error(body.message ?? 'The history could not be loaded.');
      if (mine !== requestId) return;
      data = body;
      page = body.page;
      subjects = body.subjects;
      groups = body.groups;
      kinds = body.kinds ?? [];
    } catch (caught) {
      if (mine !== requestId) return;
      error = caught instanceof Error ? caught.message : 'The history could not be loaded.';
    } finally {
      if (mine === requestId) loading = false;
    }
  }

  function applyFilters(): void {
    page = 1;
    open = null;
    void load();
  }

  function resetFilters(): void {
    person = '';
    actor = '';
    kind = '';
    from = '';
    to = '';
    dateMode = 'logged';
    applyFilters();
  }

  function go(next: number): void {
    if (!data || next < 1 || next > data.pages) return;
    page = next;
    open = null;
    void load();
  }

  onMount(() => {
    void load();
  });

  const whenFormat = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Rome',
    hour: '2-digit',
    minute: '2-digit'
  });
  const dayFormat = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Rome',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });

  /** "Fri 11 Dec 10:23", in Rome time. */
  function stamp(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return `${mediumDate(dayFormat.format(date))} ${whenFormat.format(date)}`;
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
</script>

<section class="panel admin-section ah" aria-labelledby="admin-history-title">
  <div class="ah-head">
    <h2 id="admin-history-title">History</h2>
    <p class="ah-copy">
      Every booking, cancellation, freed day, sign-in, character edit, whiteboard save, display pairing
      and admin action, newest first. Wrong codes are counted, never stored. The log is never edited or
      deleted, also when a person is renamed, merged or removed.
    </p>
    {#if data}
      <p class="ah-codes" aria-label="Wrong codes now">
        Wrong codes in the last {data.codeFailures.windowMinutes} minutes:
        office {data.codeFailures.join}, admin {data.codeFailures.admin}, display {data.codeFailures.display}.
      </p>
    {/if}
  </div>

  <form
    class="ah-filters"
    onsubmit={(event) => {
      event.preventDefault();
      applyFilters();
    }}
  >
    <label class="field">
      <span>About</span>
      <select bind:value={person} onchange={applyFilters}>
        <option value="">Everybody</option>
        {#each subjects as subject (subject.id)}
          <option value={subject.id}>{subject.name}</option>
        {/each}
      </select>
    </label>
    <label class="field">
      <span>Done by</span>
      <select bind:value={actor} onchange={applyFilters}>
        <option value="">Anybody</option>
        <option value="admin">Admin</option>
        <option value="system">The app</option>
        {#each subjects as subject (subject.id)}
          <option value={subject.id}>{subject.name}</option>
        {/each}
      </select>
    </label>
    <label class="field">
      <span>Kind</span>
      <select bind:value={kind} onchange={applyFilters}>
        <option value="">Everything</option>
        <optgroup label="Groups">
          {#each groups as group (group.key)}
            <option value={group.key}>{group.label}</option>
          {/each}
        </optgroup>
        <optgroup label="One kind">
          {#each kinds as item (item.kind)}
            <option value={item.kind}>{item.label} ({item.n})</option>
          {/each}
        </optgroup>
      </select>
    </label>
    <label class="field">
      <span>Dates mean</span>
      <select bind:value={dateMode} onchange={() => (from || to) && applyFilters()}>
        <option value="logged">Logged on</option>
        <option value="booking">Booked for</option>
      </select>
    </label>
    <label class="field">
      <span>From</span>
      <input type="date" bind:value={from} onchange={applyFilters} />
    </label>
    <label class="field">
      <span>To</span>
      <input type="date" bind:value={to} onchange={applyFilters} />
    </label>
    <div class="ah-actions">
      <button class="button button-secondary" type="button" onclick={resetFilters}>Clear filters</button>
      <a class="button button-secondary" href={csvHref} download>Export CSV</a>
    </div>
  </form>

  {#if error}
    <p class="ah-message" role="alert">{error}</p>
  {/if}

  {#if data}
    <p class="ah-count" aria-live="polite">
      {data.total === 0
        ? 'No events match.'
        : `${data.total} event${data.total === 1 ? '' : 's'}${loading ? ' · loading' : ''}`}
    </p>
    <ol class="ah-list">
      {#each data.events as event (event.id)}
        <li class="ah-row">
          <time class="ah-time" datetime={event.at}>{stamp(event.at)}</time>
          <div class="ah-body">
            <p class="ah-text">{event.text}</p>
            {#if byLine(event)}
              <p class="ah-meta">{byLine(event)}</p>
            {/if}
            {#if detailText(event)}
              <button
                class="ah-more"
                type="button"
                aria-expanded={open === event.id}
                onclick={() => (open = open === event.id ? null : event.id)}
              >
                {open === event.id ? 'Hide details' : 'Details'}
              </button>
              {#if open === event.id}
                <pre class="ah-detail">{detailText(event)}</pre>
              {/if}
            {/if}
          </div>
        </li>
      {/each}
    </ol>

    {#if data.pages > 1}
      <nav class="ah-pager" aria-label="History pages">
        <button class="button button-secondary" type="button" disabled={loading || data.page <= 1} onclick={() => go(data!.page - 1)}>
          Newer
        </button>
        <span>Page {data.page} of {data.pages}</span>
        <button class="button button-secondary" type="button" disabled={loading || data.page >= data.pages} onclick={() => go(data!.page + 1)}>
          Older
        </button>
      </nav>
    {/if}
  {:else if loading}
    <p class="ah-count">Loading…</p>
  {/if}
</section>

<style>
  .ah {
    min-width: 0;
    margin: 0;
    padding: 16px;
  }
  .ah-head h2 {
    margin: 0 0 2px;
  }
  .ah-codes {
    margin: 0 0 12px;
    color: var(--muted, #666);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
  .ah-copy,
  .ah-count,
  .ah-message {
    max-width: 72ch;
    margin: 0 0 12px;
    color: var(--muted, #666);
    font-size: 14px;
    line-height: 20px;
  }
  .ah-message {
    color: var(--ink, #111);
  }
  .ah-filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 10px;
    align-items: end;
    margin-bottom: 12px;
  }
  .ah-filters :global(select),
  .ah-filters :global(input) {
    width: 100%;
    min-width: 0;
  }
  .ah-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    grid-column: 1 / -1;
  }
  .ah-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ah-row {
    display: grid;
    grid-template-columns: 9.5rem minmax(0, 1fr);
    gap: 4px 12px;
    padding: 10px 0;
    border-top: 1px solid var(--line, #ccc);
  }
  .ah-time {
    color: var(--muted, #666);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    line-height: 20px;
  }
  .ah-body {
    min-width: 0;
  }
  .ah-text {
    margin: 0;
    overflow-wrap: anywhere;
    line-height: 20px;
  }
  .ah-meta {
    margin: 2px 0 0;
    color: var(--muted, #666);
    font-size: 13px;
    line-height: 18px;
  }
  .ah-more {
    margin: 2px 0 0;
    padding: 0;
    border: 0;
    background: none;
    color: var(--muted, #666);
    font: inherit;
    font-size: 13px;
    text-decoration: underline;
    cursor: pointer;
  }
  .ah-detail {
    margin: 6px 0 0;
    padding: 8px 10px;
    overflow-x: auto;
    border: 1px solid var(--line, #ccc);
    border-radius: 6px;
    font-size: 12px;
    line-height: 17px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .ah-pager {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--line, #ccc);
    font-size: 14px;
  }
  @media (max-width: 560px) {
    .ah-row {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
