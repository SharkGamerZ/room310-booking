<script lang="ts">
  /**
   * Section "People": one searchable list. Open a person to rename them, set the colour or the fixed seat, see and
   * revoke their devices, jump to their week, or remove them. "Merge two people" is a sheet. The second tab is the
   * character looks editor (only while the editor flag is on), loaded when you open it.
   */
  import { api, type AdminPerson } from '../../lib/api';
  import { matchesQuery } from '../../lib/admin-nav';
  import { SHOW_CHARACTER_EDITOR } from '../../lib/features';
  import { shortDate } from '../../lib/dates';
  import { colorOverridesOf, colorSlot, personColor, PERSON_COLOR_COUNT, PERSON_COLOR_NAMES } from '../../lib/people-colors';
  import Sheet from './Sheet.svelte';
  import { admin } from './store.svelte';

  type Draft = { name: string; seat: string; color: string };

  const SEAT_OPTIONS = Array.from({ length: 10 }, (_, index) => index + 1);
  const COLOR_OPTIONS = Array.from({ length: PERSON_COLOR_COUNT }, (_, index) => index);

  const data = $derived(admin.data!);
  const colours = $derived(colorOverridesOf(data.people));
  const looks = $derived(admin.route.arg === 'looks' && SHOW_CHARACTER_EDITOR);

  let query = $state('');
  let openId = $state<string | null>(
    admin.data?.people.some((entry) => entry.id === admin.route.arg) ? admin.route.arg : null
  );
  let drafts = $state<Record<string, Draft>>({});
  let merging = $state(false);
  let mergeFrom = $state('');
  let mergeTo = $state('');

  $effect(() => {
    void admin.route.arg;
    merging = false;
  });

  const people = $derived(
    [...data.people].sort((a, b) => a.name.localeCompare(b.name)).filter((entry) => matchesQuery(entry.name, query))
  );

  function current(person: AdminPerson): Draft {
    return {
      name: person.name,
      seat: person.fixedSeat === null ? '' : String(person.fixedSeat),
      color: person.color === null || person.color === undefined ? '' : String(person.color)
    };
  }

  function draftOf(person: AdminPerson): Draft {
    return (drafts[person.id] ??= current(person));
  }

  function toggle(person: AdminPerson): void {
    if (openId === person.id) {
      openId = null;
      return;
    }
    drafts[person.id] = current(person);
    openId = person.id;
  }

  function dirty(person: AdminPerson): boolean {
    const draft = draftOf(person);
    const now = current(person);
    return draft.name.trim() !== now.name || draft.seat !== now.seat || draft.color !== now.color;
  }

  function blocker(person: AdminPerson): string {
    if (person.bookingCount > 0) {
      return `${person.name} has ${person.bookingCount} booking${person.bookingCount === 1 ? '' : 's'}: cancel them or merge this character first.`;
    }
    if (person.fixedSeat !== null) return `${person.name} has a fixed seat: clear it first.`;
    return '';
  }

  async function save(person: AdminPerson): Promise<void> {
    const draft = draftOf(person);
    const name = draft.name.trim();
    const seat = draft.seat === '' ? null : Number(draft.seat);
    const color = draft.color === '' ? null : Number(draft.color);
    const nameChanged = name !== person.name;
    const seatChanged = seat !== person.fixedSeat;
    const colorChanged = color !== (person.color ?? null);
    if (!nameChanged && !seatChanged && !colorChanged) return;
    const done = await admin.run(
      async () => {
        if (nameChanged) await api.adminRename(person.id, name);
        if (seatChanged) await api.adminSetFixedSeat(person.id, seat);
        if (colorChanged) await api.adminSetColor(person.id, color);
        return true;
      },
      [nameChanged && 'Name updated.', seatChanged && 'Fixed seat updated.', colorChanged && 'Colour updated.'].filter(Boolean).join(' ')
    );
    if (done) delete drafts[person.id];
    else drafts[person.id] = draft;
  }

  async function remove(person: AdminPerson): Promise<void> {
    const yes = await admin.ask({
      title: `Remove ${person.name}?`,
      body: `The character ${person.name} is deleted and their devices are signed out. This cannot be undone.`,
      confirm: 'Remove character',
      danger: true
    });
    if (!yes) return;
    const done = await admin.run(() => api.adminRemovePerson(person.id), `${person.name} removed.`);
    if (done) openId = null;
  }

  async function trust(device: { id: string; personName: string }): Promise<void> {
    const yes = await admin.ask({
      title: `Confirm this device of ${device.personName}?`,
      body: `Only if ${device.personName} says it is theirs: a confirmed device can sign out their other devices.`,
      confirm: 'Confirm device'
    });
    if (!yes) return;
    await admin.run(() => api.adminTrustDevice(device.id), 'Device confirmed.');
  }

  async function revoke(device: { id: string; personName: string }): Promise<void> {
    const yes = await admin.ask({
      title: `Revoke this device of ${device.personName}?`,
      body: 'It will have to sign in again. Their other devices stay signed in.',
      confirm: 'Revoke device',
      danger: true
    });
    if (!yes) return;
    await admin.run(() => api.adminUnlinkDevice(device.id), 'Device revoked.');
  }

  async function merge(): Promise<void> {
    const from = data.people.find((person) => person.id === mergeFrom);
    const to = data.people.find((person) => person.id === mergeTo);
    if (!from || !to || from.id === to.id) return;
    const yes = await admin.ask({
      title: `Merge ${from.name} into ${to.name}?`,
      body: `Devices and bookings move to ${to.name}, overlapping bookings are cancelled, and ${from.name} is deleted. This cannot be undone.`,
      confirm: `Merge into ${to.name}`,
      danger: true
    });
    if (!yes) return;
    const done = await admin.run(() => api.adminMerge(from.id, to.id), 'People merged.');
    if (done) {
      merging = false;
      mergeFrom = '';
      mergeTo = '';
      openId = null;
    }
  }

  function when(iso: string): string {
    return shortDate(iso.slice(0, 10));
  }
</script>

<div class="adm-head">
  <div>
    <h2 class="adm-title">People</h2>
    <p class="adm-hint">Rename a character, set its colour or fixed seat, see its devices. A character made by mistake can be removed once it has no bookings and no fixed seat.</p>
  </div>
  <div class="pe-head-acts">
    {#if SHOW_CHARACTER_EDITOR}
      <nav class="adm-seg" aria-label="People views">
        <a href="#people" aria-current={looks ? undefined : 'page'}>People</a>
        <a href="#people/looks" aria-current={looks ? 'page' : undefined}>Looks</a>
      </nav>
    {/if}
    {#if !looks}
      <button class="button button-secondary" type="button" onclick={() => (merging = true)}>Merge two people</button>
    {/if}
  </div>
</div>

{#if looks}
  {#await import('../AdminCharacters.svelte') then module}
    {@const Looks = module.default}
    <Looks />
  {/await}
{:else}
  <div class="adm-stack">
    <label class="adm-search">
      <span class="visually-hidden">Find a person</span>
      <input type="search" placeholder="Find a person" bind:value={query} autocomplete="off" />
    </label>

    {#if people.length === 0}
      <p class="adm-empty"><strong>Nobody called “{query}”.</strong>Check the spelling.</p>
    {:else}
      <ul class="pe-list">
        {#each people as person (person.id)}
          {@const isOpen = openId === person.id}
          {@const devices = data.devices.filter((device) => device.personId === person.id)}
          {@const draft = isOpen ? draftOf(person) : null}
          <li class="adm-card pe-card" class:open={isOpen}>
            <button class="pe-head" type="button" aria-expanded={isOpen} aria-controls={`pe-${person.id}`} onclick={() => toggle(person)}>
              <i class="adm-dot flush" style:background={personColor(person.name, colours)}></i>
              <span class="pe-name">
                <strong>{person.name}</strong>
                <small>{person.bookingCount} booking{person.bookingCount === 1 ? '' : 's'} · {devices.length} device{devices.length === 1 ? '' : 's'}</small>
              </span>
              {#if person.fixedSeat !== null}<span class="adm-pill">Seat {person.fixedSeat}</span>{/if}
              <span class="pe-chev" aria-hidden="true">{isOpen ? '⌃' : '⌄'}</span>
            </button>

            {#if isOpen && draft}
              <div class="pe-body" id={`pe-${person.id}`}>
                <form
                  class="pe-form"
                  onsubmit={(event) => {
                    event.preventDefault();
                    void save(person);
                  }}
                >
                  <div class="adm-fields">
                    <label class="field">
                      <span>Name</span>
                      <input type="text" bind:value={draft.name} maxlength="24" disabled={admin.busy} autocomplete="off" />
                    </label>
                    <div class="adm-fields two">
                      <label class="field">
                        <span>Colour</span>
                        <span class="pe-colour">
                          <i class="adm-dot flush" style:background={`var(--pc${draft.color === '' ? colorSlot(person.name) : Number(draft.color)})`}></i>
                          <select bind:value={draft.color} disabled={admin.busy}>
                            <option value="">Automatic</option>
                            {#each COLOR_OPTIONS as slot}
                              <option value={String(slot)}>{PERSON_COLOR_NAMES[slot]}</option>
                            {/each}
                          </select>
                        </span>
                      </label>
                      <label class="field">
                        <span>Fixed seat</span>
                        <select bind:value={draft.seat} disabled={admin.busy}>
                          <option value="">None</option>
                          {#each SEAT_OPTIONS as seat}
                            <option value={String(seat)}>Seat {seat}</option>
                          {/each}
                        </select>
                      </label>
                    </div>
                  </div>
                  <div class="adm-acts pe-actions">
                    <button class="button" type="submit" disabled={admin.busy || !dirty(person)}>Save changes</button>
                    <a class="button button-secondary" href={`#bookings/${encodeURIComponent(person.id)}`}>Act for {person.name}</a>
                  </div>
                </form>

                <h4 class="pe-sub">Devices</h4>
                {#if devices.length === 0}
                  <p class="adm-meta">No device is signed in as {person.name}.</p>
                {:else}
                  <ul class="adm-rows">
                    {#each devices as device (device.id)}
                      <li class="adm-row">
                        <div class="adm-who">
                          <strong>{device.device ? `${device.device}, signed in` : 'Signed in'} {when(device.createdAt)}</strong>
                          <small>{device.lastSeenAt ? `Last seen ${when(device.lastSeenAt)}` : 'Never seen again'} · {device.trusted ? 'confirmed' : 'not confirmed'}</small>
                        </div>
                        {#if !device.trusted}
                          <button class="button button-tiny button-secondary" type="button" disabled={admin.busy} onclick={() => void trust(device)}>Confirm</button>
                        {/if}
                        <button class="button button-tiny button-danger" type="button" disabled={admin.busy} onclick={() => void revoke(device)}>Revoke</button>
                      </li>
                    {/each}
                  </ul>
                {/if}

                <h4 class="pe-sub">Remove</h4>
                {#if blocker(person)}
                  <p class="adm-meta">{blocker(person)}</p>
                {/if}
                <button class="button button-danger" type="button" disabled={admin.busy || blocker(person) !== ''} onclick={() => void remove(person)}>Remove {person.name}</button>
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </div>
{/if}

{#if merging}
  <Sheet title="Merge two people" onclose={() => (merging = false)}>
    <p class="adm-line">Moves the devices and bookings of the first person to the second, cancels overlapping hours, then deletes the first person.</p>
    <div class="adm-fields">
      <label class="field">
        <span>Merge this person</span>
        <select bind:value={mergeFrom} disabled={admin.busy}>
          <option value="">Choose a person…</option>
          {#each data.people as person (person.id)}
            <option value={person.id}>{person.name}</option>
          {/each}
        </select>
      </label>
      <label class="field">
        <span>Into</span>
        <select bind:value={mergeTo} disabled={admin.busy}>
          <option value="">Choose a person…</option>
          {#each data.people as person (person.id)}
            <option value={person.id}>{person.name}</option>
          {/each}
        </select>
      </label>
    </div>
    {#snippet footer()}
      <button class="button button-danger" type="button" disabled={admin.busy || !mergeFrom || !mergeTo || mergeFrom === mergeTo} onclick={() => void merge()}>Merge</button>
    {/snippet}
  </Sheet>
{/if}

<style>
  .pe-head-acts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
  }

  .pe-list {
    display: grid;
    gap: 10px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .pe-card {
    padding: 0;
  }

  .pe-card.open {
    border-color: var(--line-strong);
  }

  .pe-head {
    display: flex;
    width: 100%;
    min-height: 64px;
    align-items: center;
    gap: 12px;
    padding: 10px 16px;
    background: none;
    border: 0;
    border-radius: 14px;
    color: var(--ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .pe-head:hover {
    background: var(--surface-2);
  }

  .pe-name {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    flex-direction: column;
  }

  .pe-name strong {
    font-size: 15px;
    font-weight: 600;
    line-height: 20px;
  }

  .pe-name small {
    color: var(--muted);
    font-size: 13px;
    line-height: 18px;
  }

  .pe-chev {
    color: var(--muted);
    font-size: 18px;
  }

  .pe-body {
    padding: 4px 16px 16px;
    border-top: 1px solid var(--line);
  }

  .pe-form {
    display: grid;
    gap: 14px;
    padding-top: 14px;
  }

  .pe-colour {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .pe-colour select {
    min-width: 0;
    flex: 1 1 auto;
  }

  .pe-actions {
    gap: 8px;
  }

  .pe-sub {
    margin: 20px 0 6px;
    font-size: 14px;
    font-weight: 650;
  }
</style>
