<script lang="ts">
  /**
   * "Detect me in the office": opt-in presence by laptop (docs/presence.md). Lazy loaded from the account menu.
   * The consent text, the laptops of this person, how to register one (through the office box, or by typing the cable
   * address), and "Seen today". Everything here talks to /api/presence/*.
   */
  import { onDestroy, onMount } from 'svelte';

  let { onClose }: { onClose: () => void } = $props();

  interface Device {
    id: string;
    label: string;
    tail: string;
    createdAt: string;
  }
  interface Me {
    devices: Device[];
    today: { first: string; last: string; now: boolean } | null;
    piOnline: boolean;
    maxDevices: number;
    retentionDays: number;
  }

  let me = $state<Me | null>(null);
  let unavailable = $state(false);
  let loadError = $state('');
  let agree = $state(false);
  let label = $state('My laptop');
  let message = $state('');
  let problem = $state('');
  let busy = $state(false);
  let enrolling = $state<{ code: string; piUrl: string | null } | null>(null);
  let manualMac = $state('');
  let confirmForget = $state(false);
  let closeButton = $state<HTMLButtonElement | null>(null);
  let opener: Element | null = null;
  let timer = 0;
  let watchUntil = 0;
  let before = 0;

  async function call(method: string, url: string, body?: unknown): Promise<{ ok: boolean; status: number; data: Record<string, any> }> {
    const response = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const data = (await response.json().catch(() => ({}))) as Record<string, any>;
    return { ok: response.ok, status: response.status, data };
  }

  async function load(): Promise<void> {
    try {
      const res = await call('GET', '/api/presence/me');
      if (res.status === 503) {
        unavailable = true;
        return;
      }
      if (!res.ok) throw new Error(res.data.message ?? 'Could not load.');
      me = res.data as unknown as Me;
      if (me.devices.length > 0) agree = true; // they agreed when they registered the first laptop
      loadError = '';
    } catch (caught) {
      loadError = caught instanceof Error ? caught.message : 'Could not load.';
    }
  }

  /** After "Register this laptop" the Pi adds the laptop by itself: look every few seconds for a while. */
  function watch(): void {
    window.clearTimeout(timer);
    timer = window.setTimeout(async () => {
      await load();
      if (me && me.devices.length > before) {
        enrolling = null;
        message = 'Done: this laptop is registered.';
        return;
      }
      if (Date.now() < watchUntil && enrolling) watch();
    }, 3000);
  }

  async function register(): Promise<void> {
    if (busy) return;
    busy = true;
    problem = message = '';
    const res = await call('POST', '/api/presence/enroll/start', { label, consent: agree });
    busy = false;
    if (!res.ok) {
      problem = res.data.message ?? 'Could not start.';
      return;
    }
    enrolling = { code: res.data.code, piUrl: res.data.piUrl };
    before = me?.devices.length ?? 0;
    watchUntil = Date.parse(res.data.expiresAt);
    watch();
  }

  async function addByHand(): Promise<void> {
    if (busy) return;
    busy = true;
    problem = message = '';
    const res = await call('POST', '/api/presence/devices', { mac: manualMac, label, consent: agree });
    busy = false;
    if (!res.ok) {
      problem = res.data.message ?? 'Could not add.';
      return;
    }
    manualMac = '';
    message = res.data.warning ? `Added. ${res.data.warning}` : 'Added.';
    await load();
  }

  async function remove(device: Device): Promise<void> {
    problem = message = '';
    const res = await call('DELETE', `/api/presence/devices/${device.id}`);
    if (!res.ok) problem = res.data.message ?? 'Could not remove.';
    else message = `Removed ${device.label}.`;
    await load();
  }

  async function forget(): Promise<void> {
    problem = message = '';
    const res = await call('DELETE', '/api/presence/me');
    confirmForget = false;
    enrolling = null;
    if (!res.ok) problem = res.data.message ?? 'Could not delete.';
    else message = 'Done: your laptops and seen times are deleted.';
    await load();
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  }

  onMount(() => {
    opener = document.activeElement;
    closeButton?.focus();
    void load();
  });

  onDestroy(() => {
    window.clearTimeout(timer);
    if (opener instanceof HTMLElement) opener.focus();
  });
</script>

<svelte:window onkeydowncapture={onKeydown} />

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="back" onclick={(event) => event.target === event.currentTarget && onClose()}>
  <div class="dlg" role="dialog" aria-modal="true" aria-labelledby="pr-t" tabindex="-1">
    <div class="top">
      <h2 id="pr-t">Detect me in the office</h2>
      <button bind:this={closeButton} type="button" class="x" aria-label="Close" onclick={onClose}>
        <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M4 4l10 10M14 4L4 14" /></svg>
      </button>
    </div>

    {#if unavailable}
      <p class="note">This is not switched on yet. Ask the admin.</p>
    {:else if loadError}
      <p class="note" role="alert">{loadError}</p>
    {:else if !me}
      <p class="note">Loading…</p>
    {:else}
      <p class="status" class:on={me.today?.now} role="status">
        {#if me.today}
          Seen today {me.today.first}{me.today.now ? ' to now' : ` to ${me.today.last}`}
        {:else if me.devices.length === 0}
          Off: no laptop registered.
        {:else}
          Not seen today.
        {/if}
      </p>

      <p class="copy">
        When you register a laptop, a small box in the office (an Orange Pi on the cable network) notices it and the site
        keeps <b>when you were first and last seen each day</b>. The office screen shows your name while you are in.
        Nothing is kept minute by minute, never the full network address, and nobody uses it to check on anyone: it is a
        log, no seat is released because of it. Times are deleted after {me.retentionDays} days. You can delete everything
        here, any time.
      </p>
      {#if me.devices.length === 0}
        <label class="agree"><input type="checkbox" bind:checked={agree} /> <span>I agree, detect me when I am in the office.</span></label>
      {/if}

      {#if me.devices.length > 0}
        <h3>My laptops</h3>
        <ul class="devs">
          {#each me.devices as device (device.id)}
            <li>
              <span><b>{device.label}</b> <small>{device.tail}</small></span>
              <button type="button" class="button button-secondary small" onclick={() => void remove(device)}>Remove</button>
            </li>
          {/each}
        </ul>
      {/if}

      {#if me.devices.length < me.maxDevices}
        <h3>Register this laptop</h3>
        <label class="field">
          <span>Name of this laptop</span>
          <input class="text-input" type="text" maxlength="30" bind:value={label} />
        </label>
        <p class="hint">Use your laptop on the office cable (not Wi-Fi). Phones cannot be registered here.</p>
        {#if !enrolling}
          <button type="button" class="button" disabled={!agree || busy} onclick={() => void register()}>Register this laptop</button>
        {:else}
          <div class="steps" role="status">
            {#if enrolling.piUrl}
              <p>Open the office box and wait for “Done”. Code <code>{enrolling.code}</code>, valid 10 minutes.</p>
              <a class="button" href={enrolling.piUrl} target="_blank" rel="noopener">Open the office box</a>
              <p class="hint">Plain http on the office network. If it does not open, you are not on the cable: use the manual way below.</p>
            {:else}
              <p>The office box has not reported yet, so I cannot send you there. Use the manual way below.</p>
            {/if}
          </div>
        {/if}

        <details class="manual">
          <summary>Type the cable address by hand</summary>
          <label class="field">
            <span>Cable (ethernet) address</span>
            <input class="text-input mono" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="aa:bb:cc:dd:ee:ff" bind:value={manualMac} />
          </label>
          <button type="button" class="button button-secondary" disabled={!agree || busy || manualMac.trim() === ''} onclick={() => void addByHand()}>Add this address</button>
          <dl class="os">
            <dt>Windows</dt>
            <dd>Open Terminal and run <code>getmac /v</code>. Take the line “Ethernet”.</dd>
            <dt>macOS</dt>
            <dd>System Settings, Network, your Ethernet adapter, Details, Hardware. Or run <code>ifconfig en0</code>, line “ether”.</dd>
            <dt>Linux</dt>
            <dd>Run <code>ip link</code>. Take “link/ether” of the cable interface (eth0, enp…).</dd>
          </dl>
          <p class="hint">Do not use the Wi-Fi address: it is random and changes.</p>
        </details>
      {/if}

      {#if message}<p class="ok" role="status">{message}</p>{/if}
      {#if problem}<p class="bad" role="alert">{problem}</p>{/if}

      {#if me.devices.length > 0 || me.today}
        <div class="forget">
          {#if !confirmForget}
            <button type="button" class="button button-danger" onclick={() => (confirmForget = true)}>Forget everything</button>
          {:else}
            <p>Delete all your laptops and seen times now?</p>
            <button type="button" class="button button-danger" onclick={() => void forget()}>Yes, delete</button>
            <button type="button" class="button button-secondary" onclick={() => (confirmForget = false)}>Keep</button>
          {/if}
        </div>
      {/if}
    {/if}
  </div>
</div>

<style>
  .back {
    position: fixed;
    inset: 0;
    z-index: 60;
    background: var(--scrim);
    display: grid;
    place-items: center;
    padding: 16px;
  }
  .dlg {
    width: min(500px, 100%);
    max-height: calc(100dvh - 32px);
    overflow: auto;
    background: var(--raised);
    color: var(--ink);
    border-radius: 18px;
    box-shadow: var(--shadow-pop), inset 0 0 0 1px var(--card-edge);
    padding: 12px 20px 20px;
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h2 {
    margin: 0;
    font: 700 20px/26px var(--font-serif);
  }
  h3 {
    margin: 18px 0 6px;
    font: 650 14px/20px var(--font-sans);
  }
  .x {
    width: 44px;
    height: 44px;
    margin-right: -10px;
    border: 0;
    background: none;
    border-radius: 12px;
    display: grid;
    place-items: center;
    cursor: pointer;
    color: var(--muted);
  }
  .x svg {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
  }
  .status {
    margin: 4px 0 10px;
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--surface-2);
    font-size: 14px;
    line-height: 20px;
  }
  .status.on {
    background: var(--accent-soft);
  }
  .copy,
  .note,
  .hint {
    margin: 0 0 10px;
    font-size: 14px;
    line-height: 20px;
  }
  .hint,
  small {
    color: var(--muted);
    font-size: 13px;
  }
  .agree {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    margin: 4px 0 8px;
    min-height: 44px;
    font-size: 14px;
    line-height: 20px;
  }
  .agree input {
    width: 22px;
    height: 22px;
    margin: 0;
    flex: none;
  }
  .devs {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .devs li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    min-height: 48px;
    border-top: 1px solid var(--line);
  }
  .devs li:first-child {
    border-top: 0;
  }
  .small {
    min-height: 40px;
  }
  .field {
    display: grid;
    gap: 4px;
    margin: 0 0 8px;
    font-size: 13px;
  }
  .mono {
    font-family: var(--font-mono, ui-monospace, monospace);
  }
  .steps .button {
    text-decoration: none;
  }
  .steps p {
    margin: 0 0 10px;
    font-size: 14px;
    line-height: 20px;
  }
  .manual {
    margin: 14px 0 0;
  }
  .manual summary {
    min-height: 44px;
    display: flex;
    align-items: center;
    cursor: pointer;
    font-size: 14px;
    font-weight: 600;
  }
  .os {
    margin: 10px 0 6px;
    font-size: 13px;
    line-height: 19px;
  }
  .os dt {
    font-weight: 650;
  }
  .os dd {
    margin: 0 0 6px;
  }
  code {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 12.5px;
    background: var(--surface-2);
    padding: 1px 5px;
    border-radius: 5px;
  }
  .ok,
  .bad {
    margin: 12px 0 0;
    font-size: 14px;
    line-height: 20px;
  }
  .bad {
    color: var(--danger, #b3261e);
  }
  .forget {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    margin-top: 18px;
    padding-top: 14px;
    border-top: 1px solid var(--line);
  }
  .forget p {
    margin: 0;
    flex-basis: 100%;
    font-size: 14px;
  }
</style>
