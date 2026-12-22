<script lang="ts">
  /**
   * Section "Office": the wall screen (its code and paired displays), the office presence Pi (PresenceCard) and the
   * whiteboard saves. When a Pi waits for approval the presence card comes first.
   */
  import { api, whiteboardImageUrl, type WhiteboardSave } from '../../lib/api';
  import PresenceCard from './PresenceCard.svelte';
  import { admin } from './store.svelte';

  let draft = $state('');
  let showAll = $state(false);

  const display = $derived(admin.display);
  const saves = $derived(showAll ? admin.boardSaves : admin.boardSaves.slice(0, 6));

  const clock = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const clockTime = (iso: string): string => clock.format(new Date(iso));

  /** Empty field generates a code. Every paired display is signed out either way. */
  async function saveCode(generate: boolean): Promise<void> {
    const typed = draft.trim();
    if (display?.code && display.displays > 0) {
      const yes = await admin.ask({
        title: 'Change the display code?',
        body: `This signs out ${display.displays} paired display${display.displays === 1 ? '' : 's'}: they need the new code.`,
        confirm: 'Change code'
      });
      if (!yes) return;
    }
    const result = await admin.run(
      () => api.adminSetDisplayCode(generate || typed === '' ? undefined : typed),
      (answer) => `Display code is now ${answer.code}.`
    );
    if (result) {
      draft = '';
      await admin.loadDisplay();
    }
  }

  async function turnOff(): Promise<void> {
    const yes = await admin.ask({
      title: 'Turn the office display off?',
      body: 'Its code stops working and every paired display is signed out.',
      confirm: 'Turn off',
      danger: true
    });
    if (!yes) return;
    const done = await admin.run(() => api.adminDisableDisplay(), 'Office display turned off.');
    if (done) await admin.loadDisplay();
  }

  async function restore(save: WhiteboardSave): Promise<void> {
    const yes = await admin.ask({
      title: 'Put this drawing back?',
      body: `The drawing saved ${clockTime(save.savedAt)} goes back on top of the whiteboard. The current one stays in the list.`,
      confirm: 'Restore drawing'
    });
    if (!yes) return;
    const done = await admin.run(() => api.adminRestoreWhiteboard(save.id), 'Whiteboard restored.');
    if (done) await admin.loadBoard();
  }

  async function lockEverywhere(): Promise<void> {
    const yes = await admin.ask({
      title: 'Lock the admin page everywhere?',
      body: 'Every browser with the admin page open, this one too, has to enter the admin code again.',
      confirm: 'Lock everywhere'
    });
    if (yes) await admin.lockEverywhere();
  }
</script>

<div class="adm-head">
  <div>
    <h2 class="adm-title">Office</h2>
    <p class="adm-hint">The screen on the wall, the Pi that sees laptops, and the shared whiteboard.</p>
  </div>
</div>

<div class="adm-stack of-stack" class:urgent={admin.pending > 0}>
  <section class="adm-card of-screen" aria-labelledby="of-screen">
    <div class="adm-card-head">
      <div>
        <h3 id="of-screen">Office screen</h3>
        <p class="adm-sub">The wall monitor asks for this code once, then shows the room and today's bookings, read only. A new code signs every paired display out.</p>
      </div>
      {#if display}
        <span class="adm-pill" class:ok={display.code !== null}>{display.code ? 'On' : 'Off'}</span>
      {/if}
    </div>
    {#if display}
      {#if display.code}
        <p class="of-code">
          <span class="adm-meta">Code</span>
          <code>{display.code}</code>
          <span class="adm-meta">{display.displays} paired display{display.displays === 1 ? '' : 's'}</span>
        </p>
      {:else}
        <p class="adm-note">No code is set, so the display is off. Generate one to turn it on.</p>
      {/if}
    {/if}
    <div class="of-form">
      <label class="field of-input">
        <span>Your own code</span>
        <input type="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="32" placeholder="6 to 32 letters or digits" bind:value={draft} />
      </label>
      <div class="adm-acts">
        <button class="button button-secondary" type="button" disabled={admin.busy || draft.trim() === ''} onclick={() => void saveCode(false)}>Set code</button>
        <button class="button button-secondary" type="button" disabled={admin.busy} onclick={() => void saveCode(true)}>Generate a new code</button>
        {#if display?.code}
          <button class="button button-danger" type="button" disabled={admin.busy} onclick={() => void turnOff()}>Turn off</button>
        {/if}
      </div>
    </div>
  </section>

  <div class="of-presence"><PresenceCard /></div>

  <section class="adm-card of-board" aria-labelledby="of-board">
    <div class="adm-card-head">
      <div>
        <h3 id="of-board">Whiteboard</h3>
        <p class="adm-sub">The last saves of the shared whiteboard, newest first. The top one is on the wall. Restoring puts an older drawing back on top.</p>
      </div>
    </div>
    {#if admin.boardSaves.length === 0}
      <p class="adm-empty"><strong>Nobody has drawn on it yet.</strong>Saved drawings appear here.</p>
    {:else}
      <ul class="of-saves">
        {#each saves as save, index (save.id)}
          <li class="of-save">
            <img class="of-thumb" src={whiteboardImageUrl(save.id)} alt={`Whiteboard drawing saved ${clockTime(save.savedAt)}`} loading="lazy" width="160" height="103" />
            <span class="adm-meta">{save.by ?? 'Unknown'} · {clockTime(save.savedAt)}{save.restoredFrom ? ' · restored' : ''}</span>
            {#if index === 0}
              <span class="adm-pill ok">On the wall</span>
            {:else}
              <button class="button button-tiny button-secondary" type="button" disabled={admin.busy} onclick={() => void restore(save)}>Restore</button>
            {/if}
          </li>
        {/each}
      </ul>
      {#if admin.boardSaves.length > 6 && !showAll}
        <button class="button button-secondary of-more" type="button" onclick={() => (showAll = true)}>Show all {admin.boardSaves.length} drawings</button>
      {/if}
    {/if}
  </section>

  <section class="adm-card" aria-labelledby="of-access">
    <div class="adm-card-head">
      <div>
        <h3 id="of-access">Admin access</h3>
        <p class="adm-sub">The admin page locks itself 12 hours after the code was entered. "Lock" at the top locks this browser only.</p>
      </div>
    </div>
    <div class="adm-acts">
      <button class="button button-secondary" type="button" disabled={admin.busy} onclick={() => void lockEverywhere()}>Lock everywhere</button>
    </div>
  </section>
</div>

<style>
  .of-stack.urgent .of-presence {
    order: -1;
  }

  .of-code {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    margin: 0 0 14px;
  }

  .of-code code {
    padding: 4px 12px;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 8px;
    font-family: var(--font-mono);
    font-size: 18px;
    font-weight: 700;
    letter-spacing: 0.1em;
  }

  .of-form {
    display: grid;
    gap: 12px;
  }

  .of-input :global(input) {
    max-width: 360px;
  }

  .of-saves {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(172px, 1fr));
    gap: 14px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .of-save {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }

  .of-thumb {
    width: 100%;
    height: auto;
    aspect-ratio: 1024 / 660;
    background: #fff;
    border: 1px solid var(--line-strong);
    border-radius: 8px;
  }

  .of-more {
    margin-top: 14px;
  }
</style>
