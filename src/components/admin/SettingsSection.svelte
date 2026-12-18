<script lang="ts">
  /** Section "Settings": the days the office is closed, and the demo data used for testing. */
  import { api, type AdminClosedDay } from '../../lib/api';
  import { mediumDate, shortDate } from '../../lib/dates';
  import { admin } from './store.svelte';

  const data = $derived(admin.data!);

  let date = $state('');
  let label = $state('');

  async function addClosedDay(): Promise<void> {
    if (!date) return;
    const result = await admin.run(
      () => api.adminAddClosedDay(date, label.trim()),
      (answer) => (answer.existingBookings > 0 ? `Day closed. ${answer.existingBookings} existing booking(s) were kept.` : 'Day closed.')
    );
    if (result) {
      date = '';
      label = '';
    }
  }

  async function removeClosedDay(day: AdminClosedDay): Promise<void> {
    const national = day.source === 'national';
    const yes = await admin.ask({
      title: national ? `Open the office on ${mediumDate(day.date)}?` : `Remove the closure on ${mediumDate(day.date)}?`,
      body: national ? `${day.label} is a built-in holiday. It stays hidden until you restore it.` : `${day.label}. People can book that day again.`,
      confirm: national ? 'Open the office' : 'Remove closure'
    });
    if (yes) await admin.run(() => api.adminRemoveClosedDay(day.date), 'The office is open that day.');
  }

  async function seedDemo(): Promise<void> {
    await admin.run(
      () => api.adminDemoSeed(),
      (result) => `Demo filled: ${result.bookings} bookings on ${result.days} days, until ${shortDate(result.until)}.`
    );
  }

  async function clearDemo(): Promise<void> {
    const yes = await admin.ask({
      title: 'Delete the demo bookings?',
      body: 'All demo bookings and demo away hours are deleted. Real bookings are not touched.',
      confirm: 'Delete demo data',
      danger: true
    });
    if (yes) await admin.run(() => api.adminDemoClear(), (result) => `Demo deleted: ${result.bookings} bookings, ${result.awayHours} away hours.`);
  }
</script>

<div class="adm-head">
  <div>
    <h2 class="adm-title">Settings</h2>
    <p class="adm-hint">Closed days and demo data. Today is {mediumDate(data.today)}; bookings are shown up to {mediumDate(data.windowEnd)}.</p>
  </div>
</div>

<div class="adm-stack">
  <section class="adm-card" aria-labelledby="st-closed">
    <div class="adm-card-head">
      <div>
        <h3 id="st-closed">Closed days</h3>
        <p class="adm-sub">Holidays and office closures. Nobody can book or mark away on these days. Italian national holidays are built in; remove one to keep the office open that day.</p>
      </div>
    </div>
    <form
      class="st-form"
      onsubmit={(event) => {
        event.preventDefault();
        void addClosedDay();
      }}
    >
      <label class="field">
        <span>Date</span>
        <input type="date" bind:value={date} required disabled={admin.busy} />
      </label>
      <label class="field">
        <span>Label</span>
        <input type="text" bind:value={label} maxlength="60" placeholder="Office closed" disabled={admin.busy} />
      </label>
      <button class="button" type="submit" disabled={admin.busy || !date}>Close this day</button>
    </form>

    {#if data.closedDays.length === 0}
      <p class="adm-empty"><strong>No closed days ahead.</strong>Add a date above to close the office.</p>
    {:else}
      <ul class="adm-rows st-rows">
        {#each data.closedDays as day (day.date)}
          <li class="adm-row">
            <div class="adm-who">
              <strong>{mediumDate(day.date)}</strong>
              <small>{day.label}{day.source === 'national' ? ' · holiday' : ''}</small>
            </div>
            <button class="button button-tiny button-secondary" type="button" disabled={admin.busy} onclick={() => void removeClosedDay(day)}>
              {day.source === 'national' ? 'Open that day' : 'Remove'}
            </button>
          </li>
        {/each}
      </ul>
    {/if}

    {#if data.hiddenHolidays.length > 0}
      <h4 class="st-sub">Holidays kept open</h4>
      <ul class="adm-rows">
        {#each data.hiddenHolidays as day (day.date)}
          <li class="adm-row">
            <div class="adm-who">
              <strong>{mediumDate(day.date)}</strong>
              <small>{day.label}</small>
            </div>
            <button class="button button-tiny button-secondary" type="button" disabled={admin.busy} onclick={() => void admin.run(() => api.adminRestoreHoliday(day.date), 'Holiday restored.')}>Close again</button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="adm-card" aria-labelledby="st-demo">
    <div class="adm-card-head">
      <div>
        <h3 id="st-demo">Demo data</h3>
        <p class="adm-sub">For testing. Fills random but plausible bookings for the current week and every week up to 23 December, using the real roster. Deleting removes only what the demo created.</p>
      </div>
    </div>
    <div class="adm-acts">
      <button class="button button-secondary" type="button" disabled={admin.busy} onclick={() => void seedDemo()}>Fill demo bookings</button>
      <button class="button button-danger" type="button" disabled={admin.busy} onclick={() => void clearDemo()}>Delete demo bookings</button>
    </div>
  </section>
</div>

<style>
  .st-form {
    display: grid;
    gap: 12px;
    margin-bottom: 16px;
  }

  .st-rows {
    border-top: 1px solid var(--line);
  }

  .st-sub {
    margin: 20px 0 6px;
    font-size: 14px;
    font-weight: 650;
  }

  @media (min-width: 720px) {
    .st-form {
      grid-template-columns: 200px minmax(0, 1fr) auto;
      align-items: end;
    }
  }
</style>
