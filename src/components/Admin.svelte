<script lang="ts">
  import { onMount } from 'svelte';
  import {
    api,
    ApiError,
    type AdminClosedDay,
    type AdminData,
    type AdminDevice,
    type AdminDisplay,
    type AdminPerson,
    type BookingView,
    type Person,
    type WhiteboardSave,
    whiteboardImageUrl
  } from '../lib/api';
  import { mediumDate, shortDate } from '../lib/dates';
  import { formatHourRange } from '../../worker/rules';
  import { colorSlot, PERSON_COLOR_COUNT, PERSON_COLOR_NAMES } from '../lib/people-colors';
  import AdminCharacters from './AdminCharacters.svelte'; // CUSTOM-E4 (19/22)
  import AdminHistory from './AdminHistory.svelte';
  import AdminBookings from './AdminBookings.svelte';
  import AdminPresence from './AdminPresence.svelte';

  const SEAT_OPTIONS = Array.from({ length: 10 }, (_, index) => index + 1);

  type PersonDraft = { name: string; seat: string; color: string };

  const COLOR_OPTIONS = Array.from({ length: PERSON_COLOR_COUNT }, (_, index) => index);

  let authed = $state<boolean | null>(null);
  let code = $state('');
  let data = $state<AdminData | null>(null);
  let drafts = $state<Record<string, PersonDraft>>({});
  let busy = $state(false);
  let error = $state('');
  let notice = $state('');
  let mergeFrom = $state('');
  let mergeTo = $state('');
  let closedDate = $state('');
  let closedLabel = $state('');
  let display = $state<AdminDisplay | null>(null);
  let displayDraft = $state('');
  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  function messageOf(value: unknown): string {
    return value instanceof Error ? value.message : 'Something went wrong.';
  }

  function showNotice(message: string): void {
    notice = message;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      notice = '';
    }, 3500);
  }

  function seedDrafts(people: AdminPerson[]): void {
    const next: Record<string, PersonDraft> = {};
    for (const person of people) {
      next[person.id] = {
        name: person.name,
        seat: person.fixedSeat === null ? '' : String(person.fixedSeat),
        color: person.color === null || person.color === undefined ? '' : String(person.color)
      };
    }
    drafts = next;
  }

  function applyData(next: AdminData): void {
    data = next;
    seedDrafts(next.people);
    authed = true;
    void loadDisplay();
    void loadBoardSaves();
  }

  let boardSaves = $state<WhiteboardSave[]>([]);

  async function loadBoardSaves(): Promise<void> {
    try {
      boardSaves = (await api.adminWhiteboard()).saves;
    } catch {
      boardSaves = [];
    }
  }

  async function restoreBoard(save: WhiteboardSave): Promise<void> {
    if (!window.confirm('Put this drawing back on the whiteboard?')) return;
    busy = true;
    error = '';
    try {
      await api.adminRestoreWhiteboard(save.id);
      showNotice('Whiteboard restored.');
      await loadBoardSaves();
    } catch (caught) {
      error = messageOf(caught);
    } finally {
      busy = false;
    }
  }

  function clockTime(iso: string): string {
    return new Date(iso).toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  async function loadData(): Promise<void> {
    error = '';
    try {
      applyData(await api.adminData());
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        authed = false;
      } else {
        authed = false;
        error = messageOf(caught);
      }
    }
  }

  onMount(() => {
    void loadData();
    return () => {
      if (toastTimer) clearTimeout(toastTimer);
    };
  });

  async function login(): Promise<void> {
    if (busy) return;
    busy = true;
    error = '';
    try {
      await api.adminLogin(code);
      code = '';
      await loadData();
    } catch (caught) {
      error = messageOf(caught);
    } finally {
      busy = false;
    }
  }

  async function lock(): Promise<void> {
    await api.adminLogout().catch(() => undefined);
    authed = false;
    data = null;
    drafts = {};
    mergeFrom = '';
    mergeTo = '';
    editBooking = null;
  }

  async function refreshAfterFailure(): Promise<void> {
    try {
      const next = await api.adminData();
      data = next;
      seedDrafts(next.people);
    } catch {
      /* Keep the previous data and the visible error. */
    }
  }

  async function savePerson(person: AdminPerson, draft: PersonDraft): Promise<void> {
    if (busy) return;
    const name = draft.name.trim();
    const seat = draft.seat === '' ? null : Number(draft.seat);
    const color = draft.color === '' ? null : Number(draft.color);
    const nameChanged = name !== person.name;
    const seatChanged = seat !== person.fixedSeat;
    const colorChanged = color !== (person.color ?? null);
    if (!nameChanged && !seatChanged && !colorChanged) {
      seedDrafts(data?.people ?? []);
      return;
    }

    busy = true;
    error = '';
    try {
      if (nameChanged) {
        await api.adminRename(person.id, name);
      }
      if (seatChanged) {
        await api.adminSetFixedSeat(person.id, seat);
      }
      if (colorChanged) {
        await api.adminSetColor(person.id, color);
      }
      showNotice(
        [nameChanged && 'Name updated.', seatChanged && 'Fixed seat updated.', colorChanged && 'Colour updated.']
          .filter(Boolean)
          .join(' ')
      );
      applyData(await api.adminData());
    } catch (caught) {
      error = messageOf(caught);
      await refreshAfterFailure();
    } finally {
      busy = false;
    }
  }

  async function removePerson(person: AdminPerson): Promise<void> {
    if (
      !window.confirm(
        `Remove the character ${person.name}? Their devices are signed out. This cannot be undone.`
      )
    ) {
      return;
    }
    busy = true;
    error = '';
    try {
      await api.adminRemovePerson(person.id);
      showNotice(`${person.name} removed.`);
      applyData(await api.adminData());
    } catch (caught) {
      error = messageOf(caught);
      await refreshAfterFailure();
    } finally {
      busy = false;
    }
  }

  function removeBlocker(person: AdminPerson): string {
    if (person.bookingCount > 0) {
      return `${person.name} has ${person.bookingCount} booking${person.bookingCount === 1 ? '' : 's'}: cancel them or merge this character first.`;
    }
    if (person.fixedSeat !== null) return `${person.name} has a fixed seat: clear it first.`;
    return '';
  }

  async function cancelBooking(booking: BookingView): Promise<void> {
    const label = `${booking.name}, seat ${booking.seat} on ${mediumDate(booking.date)} (${formatHourRange(booking.startHour, booking.endHour)})`;
    if (!window.confirm(`Cancel the booking of ${label}?`)) return;
    busy = true;
    error = '';
    try {
      await api.adminCancelBooking(booking.id);
      showNotice('Booking cancelled.');
      applyData(await api.adminData());
    } catch (caught) {
      error = messageOf(caught);
    } finally {
      busy = false;
    }
  }

  /** The booking the "Bookings and away hours" section is editing (set by the Edit button of the table). */
  let editBooking = $state<BookingView | null>(null);

  async function bookingsChanged(message: string): Promise<void> {
    showNotice(message);
    try {
      applyData(await api.adminData());
    } catch (caught) {
      error = messageOf(caught);
    }
  }

  async function unlinkDevice(device: AdminDevice): Promise<void> {
    if (
      !window.confirm(
        `Revoke this device of ${device.personName}? It will have to sign in again; their other devices stay signed in.`
      )
    ) {
      return;
    }
    busy = true;
    error = '';
    try {
      await api.adminUnlinkDevice(device.id);
      showNotice('Device revoked.');
      applyData(await api.adminData());
    } catch (caught) {
      error = messageOf(caught);
    } finally {
      busy = false;
    }
  }

  async function mergePeople(): Promise<void> {
    if (!data || !mergeFrom || !mergeTo || mergeFrom === mergeTo) return;
    const from = data.people.find((person) => person.id === mergeFrom);
    const to = data.people.find((person) => person.id === mergeTo);
    if (!from || !to) return;
    if (
      !window.confirm(
        `Merge ${from.name} into ${to.name}? Devices move over, overlapping bookings are cancelled, and ${from.name} is deleted.`
      )
    ) {
      return;
    }
    busy = true;
    error = '';
    try {
      await api.adminMerge(from.id, to.id);
      mergeFrom = '';
      mergeTo = '';
      showNotice('People merged.');
      applyData(await api.adminData());
    } catch (caught) {
      error = messageOf(caught);
    } finally {
      busy = false;
    }
  }

  async function addClosedDay(): Promise<void> {
    if (busy || !closedDate) return;
    busy = true;
    error = '';
    try {
      const result = await api.adminAddClosedDay(closedDate, closedLabel.trim());
      closedDate = '';
      closedLabel = '';
      showNotice(
        result.existingBookings > 0
          ? `Day closed. ${result.existingBookings} existing booking(s) were kept.`
          : 'Day closed.'
      );
      applyData(await api.adminData());
    } catch (caught) {
      error = messageOf(caught);
    } finally {
      busy = false;
    }
  }

  async function removeClosedDay(day: AdminClosedDay): Promise<void> {
    const what =
      day.source === 'national'
        ? `Open the office on ${mediumDate(day.date)} (${day.label})? The holiday is hidden until you restore it.`
        : `Remove the closure on ${mediumDate(day.date)} (${day.label})?`;
    if (!window.confirm(what)) return;
    busy = true;
    error = '';
    try {
      await api.adminRemoveClosedDay(day.date);
      showNotice('The office is open that day.');
      applyData(await api.adminData());
    } catch (caught) {
      error = messageOf(caught);
    } finally {
      busy = false;
    }
  }

  async function restoreHoliday(date: string): Promise<void> {
    busy = true;
    error = '';
    try {
      await api.adminRestoreHoliday(date);
      showNotice('Holiday restored.');
      applyData(await api.adminData());
    } catch (caught) {
      error = messageOf(caught);
    } finally {
      busy = false;
    }
  }

  async function loadDisplay(): Promise<void> {
    try {
      display = await api.adminDisplay();
    } catch {
      display = null;
    }
  }

  /** Empty field generates a code. Every paired display is signed out either way. */
  async function saveDisplayCode(generate: boolean): Promise<void> {
    if (busy) return;
    const typed = displayDraft.trim();
    if (
      display?.code &&
      display.displays > 0 &&
      !window.confirm(
        `This signs out ${display.displays} paired display${display.displays === 1 ? '' : 's'}: they need the new code. Continue?`
      )
    ) {
      return;
    }
    busy = true;
    error = '';
    try {
      const result = await api.adminSetDisplayCode(generate || typed === '' ? undefined : typed);
      displayDraft = '';
      showNotice(`Display code is now ${result.code}.`);
      await loadDisplay();
    } catch (caught) {
      error = messageOf(caught);
    } finally {
      busy = false;
    }
  }

  async function disableDisplay(): Promise<void> {
    if (!window.confirm('Turn the office display off? Its code stops working and paired displays are signed out.')) {
      return;
    }
    busy = true;
    error = '';
    try {
      await api.adminDisableDisplay();
      showNotice('Office display turned off.');
      await loadDisplay();
    } catch (caught) {
      error = messageOf(caught);
    } finally {
      busy = false;
    }
  }

  async function seedDemo(): Promise<void> {
    if (busy) return;
    busy = true;
    error = '';
    try {
      const result = await api.adminDemoSeed();
      showNotice(
        `Demo filled: ${result.bookings} bookings on ${result.days} days, until ${shortDate(result.until)}.`
      );
      applyData(await api.adminData());
    } catch (caught) {
      error = messageOf(caught);
    } finally {
      busy = false;
    }
  }

  async function clearDemo(): Promise<void> {
    if (
      !window.confirm(
        'Delete all demo bookings and demo away hours? Real bookings are not touched.'
      )
    ) {
      return;
    }
    busy = true;
    error = '';
    try {
      const result = await api.adminDemoClear();
      showNotice(`Demo deleted: ${result.bookings} bookings, ${result.awayHours} away hours.`);
      applyData(await api.adminData());
    } catch (caught) {
      error = messageOf(caught);
    } finally {
      busy = false;
    }
  }
</script>

<div class="app-shell admin-shell">
  <header class="topbar">
    <div class="brand">
      <h1 class="brand-wordmark">Room 310</h1>
      <p class="brand-sub">Admin</p>
    </div>
    <div class="topbar-actions">
      <a class="link-button" href="/">Back to map</a>
      {#if authed}
        <button
          class="link-button admin-lock"
          type="button"
          onclick={() => void lock()}
        >
          Lock
        </button>
      {/if}
    </div>
  </header>

  {#if authed === null}
    <section class="panel admin-state-card">
      <p class="admin-state-text">Checking admin session…</p>
    </section>
  {:else if !authed}
    <div class="admin-locked">
      <section class="panel admin-lock-card">
        <h2>Admin code</h2>
        <p class="admin-copy admin-lock-copy">
          Enter ADMIN_CODE to rename or merge people, cancel bookings, change fixed
          seats or unlink devices.
        </p>
        <form
          class="admin-lock-form"
          onsubmit={(event) => {
            event.preventDefault();
            void login();
          }}
        >
          <label class="field">
            <span>Admin code</span>
            <input
              type="password"
              autocomplete="current-password"
              bind:value={code}
              required
              disabled={busy}
            />
          </label>
          {#if error}
            <p class="notice notice-error" role="alert">{error}</p>
          {/if}
          <button class="button button-wide" type="submit" disabled={busy}>
            {busy ? 'Checking…' : 'Unlock admin'}
          </button>
        </form>
      </section>
    </div>
  {:else if data}
    <div class="admin-content">
      {#if error}
        <p class="notice notice-error global-notice" role="alert">
          <span>{error}</span>
          <button
            class="notice-close"
            type="button"
            aria-label="Dismiss error"
            onclick={() => (error = '')}>×</button
          >
        </p>
      {/if}

      <p class="admin-window">
        <span class="admin-window-part">
          Today
          <time datetime={data.today}>{mediumDate(data.today)}</time>
        </span>
        <span class="admin-window-sep" aria-hidden="true">·</span>
        <span class="admin-window-part">
          bookings shown up to
          <time datetime={data.windowEnd}>{mediumDate(data.windowEnd)}</time>
        </span>
      </p>

      <div class="admin-sections">
        <section class="panel admin-section" aria-labelledby="admin-people-title">
          <div class="admin-section-head">
            <h2 id="admin-people-title">Characters, colours and fixed seats</h2>
            <p class="admin-copy">
              Rename a character, set its colour or fixed seat, or remove one made by
              mistake (only with no bookings and no fixed seat). Seat changes are
              blocked while other people hold upcoming bookings on the new seat.
              Devices are listed below, with a button to revoke each one.
            </p>
          </div>
          <ul class="admin-list person-list">
            {#each data.people as person (person.id)}
              {@const draft =
                drafts[person.id] ?? {
                  name: person.name,
                  seat: person.fixedSeat === null ? '' : String(person.fixedSeat),
                  color: person.color === null || person.color === undefined ? '' : String(person.color)
                }}
              {@const currentColor =
                person.color === null || person.color === undefined ? '' : String(person.color)}
              {@const blocker = removeBlocker(person)}
              {@const deviceCount = data.devices.filter((device) => device.personId === person.id).length}
              {@const currentSeat =
                person.fixedSeat === null ? '' : String(person.fixedSeat)}
              {@const dirty =
                draft.name.trim() !== person.name || draft.seat !== currentSeat || draft.color !== currentColor}
              <li class="person-row">
                <form
                  class="person-form"
                  onsubmit={(event) => {
                    event.preventDefault();
                    void savePerson(person, draft);
                  }}
                >
                  <div class="person-identity">
                    <input
                      class="text-input person-name"
                      type="text"
                      value={draft.name}
                      maxlength="24"
                      aria-label={`Name of ${person.name}`}
                      disabled={busy}
                      oninput={(event) => {
                        draft.name = (event.currentTarget as HTMLInputElement).value;
                      }}
                    />
                    <span class="person-id" title={person.id}>
                      {person.bookingCount} booking{person.bookingCount === 1 ? '' : 's'} · {deviceCount} device{deviceCount === 1 ? '' : 's'}{person.defaultLook ? ' · default look' : ''}
                    </span>
                  </div>
                  <label class="person-seat">
                    <span class="person-seat-label">Colour</span>
                    <span class="person-colour">
                      <i class="swatch" style:background={`var(--pc${draft.color === '' ? colorSlot(person.name) : Number(draft.color)})`} aria-hidden="true"></i>
                      <select bind:value={draft.color} disabled={busy}>
                        <option value="">Automatic</option>
                        {#each COLOR_OPTIONS as slot}
                          <option value={String(slot)}>{PERSON_COLOR_NAMES[slot]}</option>
                        {/each}
                      </select>
                    </span>
                  </label>
                  <label class="person-seat">
                    <span class="person-seat-label">Fixed seat</span>
                    <select
                      bind:value={draft.seat}
                      disabled={busy}
                    >
                      <option value="">None</option>
                      {#each SEAT_OPTIONS as seat}
                        <option value={String(seat)}>{seat}</option>
                      {/each}
                    </select>
                  </label>
                  <button
                    class="button button-secondary person-save"
                    type="submit"
                    disabled={busy || !dirty}
                  >
                    Save
                  </button>
                  <button
                    class="button button-danger person-save"
                    type="button"
                    disabled={busy || blocker !== ''}
                    title={blocker || `Remove ${person.name}`}
                    aria-label={blocker ? `Cannot remove ${person.name}: ${blocker}` : `Remove ${person.name}`}
                    onclick={() => void removePerson(person)}
                  >
                    Remove
                  </button>
                </form>
              </li>
            {/each}
          </ul>
        </section>

        <AdminBookings
          {data}
          editing={editBooking}
          onchanged={bookingsChanged}
          onclose={() => (editBooking = null)}
        />

        <AdminCharacters /> <!-- CUSTOM-E4 (20/22): character looks, editor flag only -->

        <AdminHistory />

        <AdminPresence />

        <section class="panel admin-section" aria-labelledby="admin-closed-title">
          <div class="admin-section-head">
            <h2 id="admin-closed-title">Closed days</h2>
            <p class="admin-copy">
              Holidays and office closures. Nobody can book or mark away on these
              days. Italian national holidays are built in; remove one to keep the
              office open that day.
            </p>
          </div>
          <form
            class="closed-form"
            onsubmit={(event) => {
              event.preventDefault();
              void addClosedDay();
            }}
          >
            <label class="field">
              <span>Date</span>
              <input type="date" bind:value={closedDate} required disabled={busy} />
            </label>
            <label class="field closed-label">
              <span>Label</span>
              <input
                type="text"
                bind:value={closedLabel}
                maxlength="60"
                placeholder="Office closed"
                disabled={busy}
              />
            </label>
            <button class="button button-secondary" type="submit" disabled={busy || !closedDate}>
              Add closed day
            </button>
          </form>
          {#if data.closedDays.length === 0}
            <p class="admin-empty">No closed days ahead.</p>
          {:else}
            <ul class="admin-list closed-list">
              {#each data.closedDays as day (day.date)}
                <li class="closed-row">
                  <div class="closed-info">
                    <strong>{mediumDate(day.date)}</strong>
                    <span class="closed-meta">
                      {day.label}{day.source === 'national' ? ' · holiday' : ''}
                    </span>
                  </div>
                  <button
                    class="button button-tiny button-danger"
                    type="button"
                    disabled={busy}
                    onclick={() => void removeClosedDay(day)}>Remove</button
                  >
                </li>
              {/each}
            </ul>
          {/if}
          {#if data.hiddenHolidays.length > 0}
            <p class="admin-copy closed-hidden-title">Holidays kept open</p>
            <ul class="admin-list closed-list">
              {#each data.hiddenHolidays as day (day.date)}
                <li class="closed-row">
                  <div class="closed-info">
                    <strong>{mediumDate(day.date)}</strong>
                    <span class="closed-meta">{day.label}</span>
                  </div>
                  <button
                    class="button button-tiny button-secondary"
                    type="button"
                    disabled={busy}
                    onclick={() => void restoreHoliday(day.date)}>Restore</button
                  >
                </li>
              {/each}
            </ul>
          {/if}
        </section>

        <section class="panel admin-section" aria-labelledby="admin-display-title">
          <div class="admin-section-head">
            <h2 id="admin-display-title">Office display</h2>
            <p class="admin-copy">
              The wall monitor opens <strong>/tv</strong> and asks for this code once. It then
              shows the room and today's bookings, read only. A new code signs every paired
              display out.
            </p>
          </div>
          {#if display}
            <p class="display-code-line">
              {#if display.code}
                Code <code class="display-code">{display.code}</code>
                <span class="closed-meta"
                  >· {display.displays} paired display{display.displays === 1 ? '' : 's'}</span
                >
              {:else}
                <span class="admin-empty">No code set: the display is off.</span>
              {/if}
            </p>
          {/if}
          <div class="demo-actions">
            <input
              class="text-input display-input"
              type="text"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              maxlength="32"
              placeholder="Type a code (6 to 32 letters or digits)"
              aria-label="New display code"
              bind:value={displayDraft}
            />
            <button
              class="button button-secondary"
              type="button"
              disabled={busy || displayDraft.trim() === ''}
              onclick={() => void saveDisplayCode(false)}>Set code</button
            >
            <button
              class="button button-secondary"
              type="button"
              disabled={busy}
              onclick={() => void saveDisplayCode(true)}>Generate new code</button
            >
            {#if display?.code}
              <button
                class="button button-danger"
                type="button"
                disabled={busy}
                onclick={() => void disableDisplay()}>Turn off</button
              >
            {/if}
          </div>
        </section>

        <section class="panel admin-section" aria-labelledby="admin-demo-title">
          <div class="admin-section-head">
            <h2 id="admin-demo-title">Demo data</h2>
            <p class="admin-copy">
              For testing before launch. Fills random but plausible bookings for the
              current week and every week up to 23 December, using the real roster.
              Deleting removes only what the demo created.
            </p>
          </div>
          <div class="demo-actions">
            <button
              class="button button-secondary"
              type="button"
              disabled={busy}
              onclick={() => void seedDemo()}>Fill demo bookings</button
            >
            <button
              class="button button-danger"
              type="button"
              disabled={busy}
              onclick={() => void clearDemo()}>Delete demo bookings</button
            >
          </div>
        </section>

        <section class="panel admin-section" aria-labelledby="admin-bookings-title">
          <div class="admin-section-head">
            <h2 id="admin-bookings-title">Upcoming bookings</h2>
            <p class="admin-copy">Edit the seat or hours of any booking in the booking window, or cancel it. To add bookings, see "Bookings and away hours" above.</p>
          </div>
          {#if data.bookings.length === 0}
            <p class="admin-empty">No upcoming bookings.</p>
          {:else}
            <div class="booking-table-wrap">
              <table class="admin-table booking-table">
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Hours</th>
                    <th scope="col">Seat</th>
                    <th scope="col">Person</th>
                    <th scope="col" class="table-action">
                      <span class="visually-hidden">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {#each data.bookings as booking (booking.id)}
                    <tr>
                      <td data-label="Date">{mediumDate(booking.date)}</td>
                      <td data-label="Hours" class="mono">
                        {formatHourRange(booking.startHour, booking.endHour)}
                      </td>
                      <td data-label="Seat" class="mono">{booking.seat}</td>
                      <td data-label="Person">
                        <span class="booking-person">
                          <span class="booking-person-name" title={booking.name}>
                            {booking.name}
                          </span>
                          {#if booking.isGuest}
                            <span class="booking-guest">
                              · guest{booking.guestName ? `: ${booking.guestName}` : ''}
                            </span>
                          {/if}
                        </span>
                      </td>
                      <td class="table-action booking-action" data-label="Action">
                        <button
                          class="button button-tiny button-secondary"
                          type="button"
                          disabled={busy}
                          onclick={() => (editBooking = booking)}>Edit</button
                        >
                        <button
                          class="button button-tiny button-danger"
                          type="button"
                          disabled={busy}
                          onclick={() => void cancelBooking(booking)}>Cancel</button
                        >
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </section>

        <div class="admin-pairs">
          <section class="panel admin-section" aria-labelledby="admin-merge-title">
            <div class="admin-section-head">
              <h2 id="admin-merge-title">Merge people</h2>
              <p class="admin-copy">
                Moves devices and bookings to the target person, cancels overlapping
                hours, then deletes the source person.
              </p>
            </div>
            <div class="merge-controls">
              <label class="field merge-field">
                <span>Merge</span>
                <select bind:value={mergeFrom} disabled={busy}>
                  <option value="">Choose person…</option>
                  {#each data.people as person (person.id)}
                    <option value={person.id}>{person.name}</option>
                  {/each}
                </select>
              </label>
              <label class="field merge-field">
                <span>Into</span>
                <select bind:value={mergeTo} disabled={busy}>
                  <option value="">Choose person…</option>
                  {#each data.people as person (person.id)}
                    <option value={person.id}>{person.name}</option>
                  {/each}
                </select>
              </label>
              <button
                class="button button-danger merge-submit"
                type="button"
                disabled={busy || !mergeFrom || !mergeTo || mergeFrom === mergeTo}
                onclick={() => void mergePeople()}>Merge</button
              >
            </div>
          </section>

          <section class="panel admin-section" aria-labelledby="admin-devices-title">
            <div class="admin-section-head">
              <h2 id="admin-devices-title">Devices</h2>
              <p class="admin-copy">
                One row per signed-in device, and a person can have several. Revoking one
                signs only that device out.
              </p>
            </div>
            {#if data.devices.length === 0}
              <p class="admin-empty">No devices.</p>
            {:else}
              <ul class="admin-list device-list">
                {#each data.devices as device (device.id)}
                  <li class="device-row">
                    <div class="device-info">
                      <strong class="device-person">{device.personName}</strong>
                      <span class="device-meta">
                        created {shortDate(device.createdAt.slice(0, 10))}
                        {#if device.lastSeenAt}
                          · last seen {shortDate(device.lastSeenAt.slice(0, 10))}
                        {/if}
                      </span>
                      <span class="device-id" title={device.id}>{device.id}</span>
                    </div>
                    <button
                      class="button button-tiny button-danger"
                      type="button"
                      disabled={busy}
                      onclick={() => void unlinkDevice(device)}>Revoke</button
                    >
                  </li>
                {/each}
              </ul>
            {/if}
          </section>

          <section class="panel admin-section" aria-labelledby="admin-board-title">
            <div class="admin-section-head">
              <h2 id="admin-board-title">Whiteboard</h2>
              <p class="admin-copy">
                The last saves of the shared whiteboard, newest first (the top one is
                on the wall). Restoring puts an older drawing back on top.
              </p>
            </div>
            {#if boardSaves.length === 0}
              <p class="admin-empty">Nobody has drawn on it yet.</p>
            {:else}
              <ul class="board-saves">
                {#each boardSaves as save, index (save.id)}
                  <li class="board-save">
                    <img
                      class="board-thumb"
                      src={whiteboardImageUrl(save.id)}
                      alt={`Whiteboard drawing saved ${clockTime(save.savedAt)}`}
                      loading="lazy"
                      width="160"
                      height="103"
                    />
                    <span class="device-meta">
                      {save.by ?? 'Unknown'} · {clockTime(save.savedAt)}
                      {#if save.restoredFrom}· restored{/if}
                    </span>
                    {#if index === 0}
                      <span class="away-chip">On the wall</span>
                    {:else}
                      <button
                        class="button button-tiny"
                        type="button"
                        disabled={busy}
                        onclick={() => void restoreBoard(save)}>Restore</button
                      >
                    {/if}
                  </li>
                {/each}
              </ul>
            {/if}
          </section>

          {#if data.releases.length > 0}
            <section
              class="panel admin-section admin-away"
              aria-labelledby="admin-away-title"
            >
              <div class="admin-section-head">
                <h2 id="admin-away-title">Away hours</h2>
                <p class="admin-copy">Fixed seats released by their owners.</p>
              </div>
              <ul class="admin-list away-list">
                {#each data.releases as release}
                  <li class="away-row">
                    <strong class="away-person">{release.personName}</strong>
                    <span class="away-chip">
                      {mediumDate(release.date)} · {formatHourRange(
                        release.startHour,
                        release.endHour
                      )}
                    </span>
                  </li>
                {/each}
              </ul>
            </section>
          {/if}
        </div>
      </div>
    </div>
  {/if}
</div>

{#if notice}
  <div class="toast" role="status">{notice}</div>
{/if}

<style>
  .board-saves {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
    gap: 12px;
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
  }

  .board-save {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }

  .board-thumb {
    width: 100%;
    height: auto;
    aspect-ratio: 1024 / 660;
    background: #fff;
    border: 1px solid var(--line-strong);
    border-radius: 6px;
  }

  .admin-shell :is(a, button, input, select):focus-visible {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }

  .admin-shell .topbar {
    margin-bottom: 16px;
  }

  .admin-lock {
    min-width: 44px;
    justify-content: center;
  }

  .admin-state-card {
    max-width: 480px;
    margin: 48px auto 0;
    padding: 24px;
  }

  .admin-state-text {
    margin: 0;
    color: var(--muted);
    font-size: 13px;
    line-height: 18px;
  }

  .admin-locked {
    margin-top: 48px;
  }

  .admin-shell .panel.admin-lock-card {
    max-width: 480px;
    margin: 0 auto;
    padding: 24px;
  }

  .admin-lock-card h2 {
    margin-bottom: 0;
  }

  .admin-copy {
    margin: 4px 0 0;
    color: var(--muted);
    font-size: 13px;
    font-weight: 400;
    line-height: 18px;
  }

  .admin-lock-copy {
    margin-top: 8px;
  }

  .admin-lock-form {
    display: flex;
    flex-direction: column;
    gap: 16px;
    margin-top: 20px;
  }

  .admin-lock-form .button {
    min-height: 48px;
  }

  .admin-content {
    min-width: 0;
  }

  .admin-window {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 6px;
    margin: 0 0 16px;
    color: var(--muted);
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
  }

  .admin-window-part {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 4px;
  }

  .admin-window time {
    color: var(--ink);
    font-family: var(--font-mono);
    font-weight: 500;
    white-space: nowrap;
  }

  .admin-window-sep {
    /* --line-strong is a border colour (3.2:1 on the page); the separator is text and needs 4.5:1 */
    color: var(--muted);
  }

  .admin-content .global-notice {
    margin: 0 0 16px;
  }

  .admin-sections {
    display: grid;
    gap: 16px;
    min-width: 0;
  }

  .admin-shell .panel.admin-section {
    min-width: 0;
    margin: 0;
    padding: 16px;
  }

  .admin-section-head {
    margin-bottom: 12px;
  }

  .admin-section-head h2 {
    margin-bottom: 2px;
  }

  .admin-section-head .admin-copy {
    max-width: 72ch;
  }

  .admin-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .admin-empty {
    margin: 0;
    padding: 8px 0 4px;
    color: var(--muted);
    font-size: 13px;
    line-height: 18px;
  }

  /* People and fixed seats */

  .person-list {
    border-top: 1px solid var(--line);
  }

  .person-row {
    min-height: 72px;
    padding: 12px 0;
    border-bottom: 1px solid var(--line);
    list-style: none;
  }

  .person-row:last-child {
    padding-bottom: 0;
    border-bottom: 0;
  }

  .person-form {
    display: grid;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr) 150px 140px 96px 96px;
    gap: 12px;
    align-items: end;
  }

  .person-colour {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .person-colour .swatch {
    flex: none;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    box-shadow: 0 0 0 1px var(--line-strong);
  }

  .person-colour select {
    min-width: 0;
    width: 120px;
  }

  @media (max-width: 599px) {
    /* The phone card gives the colour field half a row: the select takes what the swatch leaves ("Automatic" was cut) */
    .person-colour {
      min-width: 0;
    }

    .person-colour select {
      flex: 1 1 auto;
      width: auto;
    }

    /* Half a row is too narrow for "Automatic" (it was cut to "Automat"): the colour field gets a whole row. */
    .person-seat:has(.person-colour) {
      grid-column: 1 / -1;
    }

    .person-form .button-danger.person-save {
      grid-column: 1 / -1;
    }
  }

  .person-identity {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 2px;
  }

  .person-name.text-input {
    width: 100%;
    max-width: none;
  }

  .person-id {
    display: block;
    max-width: 100%;
    overflow: hidden;
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 400;
    line-height: 14px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .person-seat {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 4px;
  }

  .person-seat-label {
    color: var(--muted);
    font-size: 11px;
    font-weight: 600;
    line-height: 14px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .person-seat select {
    width: 140px;
    max-width: 100%;
  }

  .person-save {
    width: 96px;
    min-height: 48px;
    padding: 0 12px;
  }

  /* Upcoming bookings */

  .booking-table-wrap {
    margin-top: 4px;
  }

  .booking-table {
    width: 100%;
    border-collapse: collapse;
    color: var(--ink);
    font-size: 13px;
    line-height: 18px;
    text-align: left;
  }

  .booking-table th {
    padding: 8px 12px;
    border-bottom: 1px solid var(--line);
    color: var(--muted);
    font-size: 11px;
    font-weight: 600;
    line-height: 14px;
    letter-spacing: 0.08em;
    text-align: left;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .booking-table tbody tr {
    height: 44px;
  }

  .booking-table td {
    padding: 12px;
    border-bottom: 1px solid var(--line);
    vertical-align: middle;
  }

  .booking-table tbody tr:last-child td {
    border-bottom: 0;
  }

  .booking-table .mono {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .booking-table .table-action {
    text-align: right;
    white-space: nowrap;
  }

  .booking-table .booking-action .button + .button {
    margin-left: 6px;
  }

  .booking-person {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 1px 4px;
  }

  .booking-person-name {
    min-width: 0;
    overflow-wrap: anywhere;
    font-weight: 600;
  }

  .booking-guest {
    color: var(--muted);
    font-size: 12px;
    font-weight: 400;
    line-height: 16px;
    overflow-wrap: anywhere;
  }

  /* Merge people, Devices, Away hours */

  .admin-pairs {
    display: grid;
    min-width: 0;
    gap: 16px;
  }

  .merge-controls {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    align-items: end;
  }

  .merge-field {
    min-width: 0;
  }

  .merge-submit {
    width: 100%;
    min-height: 48px;
  }

  .device-list,
  .away-list {
    border-top: 1px solid var(--line);
  }

  .device-row {
    display: flex;
    min-height: 64px;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 0;
    border-bottom: 1px solid var(--line);
    list-style: none;
  }

  .device-row:last-child {
    padding-bottom: 0;
    border-bottom: 0;
  }

  .device-info {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 1px;
  }

  .device-person {
    font-size: 14px;
    font-weight: 600;
    line-height: 20px;
    overflow-wrap: anywhere;
  }

  .device-meta {
    color: var(--muted);
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
    overflow-wrap: anywhere;
  }

  .device-id {
    display: block;
    max-width: 100%;
    overflow: hidden;
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 400;
    line-height: 14px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .device-row .button {
    flex: 0 0 auto;
  }

  .away-row {
    display: flex;
    min-height: 56px;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    padding: 10px 0;
    border-bottom: 1px solid var(--line);
    list-style: none;
  }

  .away-row:last-child {
    padding-bottom: 0;
    border-bottom: 0;
  }

  .away-person {
    font-size: 14px;
    font-weight: 600;
    line-height: 20px;
    overflow-wrap: anywhere;
  }

  .away-chip {
    display: inline-flex;
    min-height: 28px;
    align-items: center;
    padding: 4px 10px;
    background: var(--accent-soft);
    border-radius: 999px;
    color: var(--accent-soft-ink);
    font-family: var(--font-mono);
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
  }

  @media (min-width: 600px) {
    .admin-shell .panel.admin-section {
      padding: 20px;
    }

    .person-list,
    .device-list,
    .away-list {
      margin-top: 4px;
    }
  }

  @media (min-width: 900px) {
    .admin-shell .panel.admin-section {
      padding: 24px;
    }

    .admin-pairs {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 24px;
      align-items: start;
    }

    .admin-pairs .admin-away {
      grid-column: 1 / -1;
    }

    .merge-controls {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
    }

    .merge-submit {
      grid-column: 1 / -1;
    }
  }

  @media (max-width: 599px) {
    .person-list {
      display: grid;
      gap: 12px;
      margin-top: 4px;
      border-top: 0;
    }

    .person-row {
      min-height: 0;
      padding: 12px;
      background: var(--bg);
      border: 1px solid var(--line);
      border-radius: 12px;
    }

    .person-row:last-child {
      padding-bottom: 12px;
      border-bottom: 1px solid var(--line);
    }

    .person-form {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 10px 8px;
    }

    .person-identity {
      grid-column: 1 / -1;
    }

    .person-save {
      width: 100%;
    }

    .booking-table-wrap {
      overflow: visible;
    }

    .booking-table,
    .booking-table tbody,
    .booking-table tr,
    .booking-table td {
      display: block;
      width: 100%;
    }

    .booking-table thead {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      clip-path: inset(50%);
      white-space: nowrap;
    }

    .booking-table tbody {
      display: grid;
      gap: 12px;
    }

    .booking-table tbody tr {
      height: auto;
      padding: 12px;
      background: var(--bg);
      border: 1px solid var(--line);
      border-radius: 12px;
    }

    .booking-table td {
      display: flex;
      min-height: 0;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      padding: 2px 0;
      border: 0;
      text-align: right;
    }

    .booking-table td::before {
      content: attr(data-label);
      flex: 0 0 auto;
      color: var(--muted);
      font-size: 11px;
      font-weight: 600;
      line-height: 14px;
      letter-spacing: 0.08em;
      text-align: left;
      text-transform: uppercase;
    }

    .booking-table td.booking-action {
      display: flex;
      gap: 8px;
      padding-top: 10px;
    }

    .booking-table td.booking-action::before {
      content: none;
    }

    .booking-table .table-action {
      text-align: left;
    }

    .booking-table td.booking-action .button {
      flex: 1 1 0;
      width: auto;
    }

    .booking-person {
      flex-direction: column;
      align-items: flex-end;
      gap: 1px;
      text-align: right;
    }

    .device-row {
      align-items: flex-start;
    }

    .away-row {
      align-items: flex-start;
    }

    .away-chip {
      max-width: 100%;
      overflow-wrap: anywhere;
      white-space: normal;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .admin-shell :is(a, button, input, select) {
      transition-duration: 0ms;
    }
  }

  .closed-form {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 12px;
    margin-bottom: 14px;
  }

  .closed-label {
    flex: 1 1 180px;
  }

  .closed-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 0;
  }

  .closed-info {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .closed-meta {
    color: var(--muted);
    font-size: 13px;
  }

  .closed-hidden-title {
    margin-top: 16px;
  }

  .demo-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }

  .display-code-line {
    margin: 0 0 12px;
  }

  .display-code {
    font-family: var(--font-mono);
    font-size: 1.15em;
    letter-spacing: 0.08em;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 2px 8px;
  }

  .display-input {
    flex: 1 1 220px;
    min-width: 0;
  }
</style>
