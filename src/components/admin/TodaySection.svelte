<script lang="ts">
  /**
   * Section "Today": the ten seats of today with who sits there, who freed a fixed seat, who the office Pi has seen,
   * and what needs the admin (Pi pairings to approve, a silent Pi, wrong codes). Read only; every name leads to
   * that person's week in Bookings.
   */
  import { onMount } from 'svelte';
  import { boardSummary, seatBoard } from '../../lib/admin-nav';
  import { colorOverridesOf, personColor } from '../../lib/people-colors';
  import { formatHour, formatHourRange } from '../../../worker/rules';
  import { admin, adminFetch } from './store.svelte';

  interface CodeFailures {
    join: number;
    admin: number;
    display: number;
    windowMinutes: number;
  }

  const data = $derived(admin.data!);
  const colours = $derived(colorOverridesOf(data.people));
  const board = $derived(seatBoard(data.today, data.people, data.bookings, data.releases));
  // Shown only once someone has enrolled a laptop (presence is off since 2026-12-18: the Pi is not on the office VLAN).
  const presence = $derived(admin.presence?.available && admin.presence.enrolled.length > 0 ? admin.presence : null);
  const seenNames = $derived(new Set(presence?.seen.map((row) => row.name) ?? []));
  const enrolledNames = $derived(new Set(presence?.enrolled.map((row) => row.name) ?? []));

  const dayLabel = $derived(
    new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
      new Date(`${data.today}T00:00:00Z`)
    )
  );

  const awayToday = $derived.by(() => {
    const by = new Map<string, { id: string; name: string; seat: number | null; ranges: string[] }>();
    for (const range of data.releases) {
      if (range.date !== data.today) continue;
      const person = data.people.find((entry) => entry.id === range.personId);
      const row = by.get(range.personId) ?? { id: range.personId, name: range.personName, seat: person?.fixedSeat ?? null, ranges: [] };
      row.ranges.push(formatHourRange(range.startHour, range.endHour));
      by.set(range.personId, row);
    }
    return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
  });

  let failures = $state<CodeFailures | null>(null);
  onMount(() => {
    void adminFetch<{ codeFailures: CodeFailures }>('/api/admin/history?pageSize=1')
      .then((body) => (failures = body.codeFailures))
      .catch(() => (failures = null));
  });

  const wrongCodes = $derived(failures ? failures.join + failures.admin + failures.display : 0);
  const silentPi = $derived(
    presence !== null && presence.tokens.some((token) => !token.revokedAt) && (presence.diagnostics === null || presence.diagnostics.stale)
  );
  const hasNeeds = $derived(admin.pending > 0 || silentPi || wrongCodes > 0);

  function seenState(name: string): 'seen' | 'waiting' | '' {
    if (!presence) return '';
    if (seenNames.has(name)) return 'seen';
    return enrolledNames.has(name) ? 'waiting' : '';
  }

  function seenAt(name: string): string {
    const row = presence?.seen.find((entry) => entry.name === name);
    return row ? row.first : '';
  }
</script>

<div class="adm-head">
  <div>
    <h2 class="adm-title">Today</h2>
    <p class="adm-hint"><strong>{dayLabel}.</strong> {boardSummary(board)}.</p>
  </div>
</div>

<div class="adm-stack">
  {#if hasNeeds}
    <section class="td-needs" aria-label="Needs you">
      {#if admin.pending > 0}
        <a class="td-need" href="#office">
          <span class="adm-pill warn">{admin.pending}</span>
          <span>{admin.pending === 1 ? 'A Pi is' : 'Pis are'} waiting for your approval</span>
          <span class="td-go" aria-hidden="true">›</span>
        </a>
      {/if}
      {#if silentPi}
        <a class="td-need" href="#office">
          <span class="adm-pill warn">Pi</span>
          <span>The office Pi has not reported lately, so nobody can be seen</span>
          <span class="td-go" aria-hidden="true">›</span>
        </a>
      {/if}
      {#if wrongCodes > 0 && failures}
        <a class="td-need" href="#history">
          <span class="adm-pill bad">{wrongCodes}</span>
          <span>
            wrong code{wrongCodes === 1 ? '' : 's'} in the last {failures.windowMinutes} minutes
            (office {failures.join}, admin {failures.admin}, display {failures.display})
          </span>
          <span class="td-go" aria-hidden="true">›</span>
        </a>
      {/if}
    </section>
  {/if}

  <section class="adm-card" aria-labelledby="td-seats">
    <div class="adm-card-head">
      <div>
        <h3 id="td-seats">Seats</h3>
        <p class="adm-sub">Tap a name to act for that person.</p>
      </div>
    </div>
    <ol class="td-seats">
      {#each board as tile (tile.seat)}
        {@const first = tile.holders[0]}
        {@const mark = first ? seenState(first.name) : ''}
        <li>
          <svelte:element
            this={first || tile.owner ? 'a' : 'div'}
            class="td-seat {tile.state}"
            href={first || tile.owner ? `#bookings/${encodeURIComponent((first ?? { personId: tile.owner!.id }).personId)}` : undefined}
          >
            <span class="td-num adm-mono">{tile.seat}</span>
            <span class="td-body">
              {#if first}
                <strong>
                  <i class="adm-dot" style:background={personColor(first.name, colours)}></i>
                  {first.kind === 'guest' ? `Guest${first.guestName ? `: ${first.guestName}` : ''}` : first.name}
                </strong>
                <small class="adm-mono">
                  {formatHourRange(first.startHour, first.endHour)}{tile.holders.length > 1 ? ` · +${tile.holders.length - 1} more` : ''}
                </small>
              {:else if tile.state === 'away' && tile.owner}
                <strong>{tile.owner.name}</strong>
                <small>Away, seat is free</small>
              {:else}
                <strong class="td-free">Free</strong>
                <small>All day</small>
              {/if}
            </span>
            {#if mark === 'seen'}
              <span class="td-mark seen" title={`Seen ${seenAt(first!.name)}`}>Seen</span>
            {:else if mark === 'waiting'}
              <span class="td-mark" title="Enrolled, not seen yet today">Not seen</span>
            {:else if first?.kind === 'fixed'}
              <span class="td-mark" title="Fixed seat">Fixed seat</span>
            {/if}
          </svelte:element>
        </li>
      {/each}
    </ol>
  </section>

  <div class="adm-cols">
    <section class="adm-card" aria-labelledby="td-away">
      <div class="adm-card-head">
        <div>
          <h3 id="td-away">Away today</h3>
          <p class="adm-sub">Fixed seats their owners freed.</p>
        </div>
      </div>
      {#if awayToday.length === 0}
        <p class="adm-empty"><strong>Nobody is away.</strong>Every fixed seat is in use.</p>
      {:else}
        <ul class="adm-rows">
          {#each awayToday as row (row.id)}
            <li class="adm-row">
              <div class="adm-who">
                <strong><i class="adm-dot" style:background={personColor(row.name, colours)}></i> {row.name}</strong>
                <small>{row.seat !== null ? `Seat ${row.seat}` : 'No fixed seat'}</small>
              </div>
              <span class="adm-pill away adm-mono">{row.ranges.join(', ')}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    {#if presence}
    <section class="adm-card" aria-labelledby="td-seen">
      <div class="adm-card-head">
        <div>
          <h3 id="td-seen">Seen in the office</h3>
          <p class="adm-sub">From the laptops the office Pi detects. A log only: no seat is released because of it.</p>
        </div>
      </div>
      {#if !presence}
        <p class="adm-empty">
          <strong>Presence is off.</strong>
          Pair the office Pi to see who is in.
          <br /><a class="button button-secondary" href="#office">Open Office</a>
        </p>
      {:else if presence.seen.length === 0}
        <p class="adm-empty"><strong>Nobody seen yet today.</strong>{presence.enrolled.length} {presence.enrolled.length === 1 ? 'person has' : 'people have'} enrolled a laptop.</p>
      {:else}
        <ul class="td-seen">
          {#each presence.seen as row (row.name)}
            <li class="adm-pill ok"><strong>{row.name}</strong> <span class="adm-mono">{row.first}{row.last !== row.first ? ` to ${row.last}` : ''}</span></li>
          {/each}
        </ul>
        {#if presence.notSeen.length > 0}
          <p class="adm-note td-notseen">
            Booked, not seen yet: {presence.notSeen.map((row) => `${row.name} (${formatHour(row.from)})`).join(', ')}.
          </p>
        {/if}
      {/if}
    </section>
    {/if}
  </div>
</div>

<style>
  .td-needs {
    display: grid;
    gap: 8px;
  }

  .td-need {
    display: flex;
    min-height: 52px;
    align-items: center;
    gap: 12px;
    padding: 8px 14px;
    background: var(--gold-soft);
    border-radius: 12px;
    color: var(--gold-ink);
    font-size: 14px;
    font-weight: 500;
    line-height: 20px;
    text-decoration: none;
  }

  .td-need :global(.adm-pill) {
    background: var(--surface);
  }

  .td-need span:nth-child(2) {
    min-width: 0;
    flex: 1 1 auto;
  }

  .td-go {
    font-size: 22px;
  }

  .td-seats {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .td-seat {
    display: flex;
    min-height: 92px;
    flex-wrap: wrap;
    align-content: space-between;
    align-items: flex-start;
    gap: 6px 8px;
    height: 100%;
    padding: 10px;
    background: var(--surface);
    border: 1px solid var(--line-strong);
    border-radius: 12px;
    color: var(--ink);
    text-decoration: none;
  }

  a.td-seat:hover {
    background: var(--accent-soft);
    border-color: var(--accent);
  }

  .td-seat.free {
    background: transparent;
    border-style: dashed;
    border-color: var(--line-strong);
    color: var(--muted);
  }

  .td-seat.away {
    background: var(--accent-soft);
    border-color: transparent;
    color: var(--accent-soft-ink);
  }

  .td-num {
    display: inline-flex;
    width: 28px;
    height: 28px;
    flex: none;
    align-items: center;
    justify-content: center;
    background: var(--surface-2);
    border-radius: 8px;
    font-size: 14px;
    font-weight: 700;
  }

  .td-body {
    display: flex;
    min-width: 0;
    flex: 1 1 100%;
    flex-direction: column;
    order: 2;
  }

  .td-body strong {
    overflow: hidden;
    font-size: 14px;
    font-weight: 600;
    line-height: 19px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .td-body small {
    overflow: hidden;
    color: var(--muted);
    font-size: 12.5px;
    line-height: 17px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .td-seat.away .td-body small {
    color: inherit;
  }

  .td-free {
    font-weight: 500;
  }

  .td-mark {
    flex: none;
    order: 1;
    margin-left: auto;
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
  }

  .td-mark.seen {
    padding: 1px 8px;
    background: var(--success-soft);
    border-radius: 999px;
    color: var(--success);
  }

  .td-notseen {
    margin: 12px 0 0;
  }

  .td-seen {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .td-seen li {
    min-height: 32px;
    gap: 8px;
    font-weight: 500;
  }

  @media (min-width: 700px) {
    .td-seats {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }
  }
</style>
