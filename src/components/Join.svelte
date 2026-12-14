<script lang="ts">
  /**
   * Sign-in in two steps. 1) The office code, once per device (it is remembered on the device,
   * so signing out and in again does not ask for it twice). 2) "Who are you?": every
   * character is on screen, you tap your name and enter; or you add yourself.
   */
  import { onMount } from 'svelte';
  import { openingHoursText } from '../lib/hours-text';
  import { api, ApiError, type CharacterEntry, type MeData } from '../lib/api';
  import FighterSelect from './fighter/FighterSelect.svelte';

  let { onJoined, notice = '' }: { onJoined: (data: MeData) => void; notice?: string } = $props();

  const CODE_KEY = 'room310.office-code';

  type Step = 'start' | 'code' | 'fighters';
  let step = $state<Step>('start');
  let code = $state('');
  let characters = $state<CharacterEntry[]>([]);
  let busy = $state(false);
  let error = $state('');

  function messageOf(value: unknown): string {
    return value instanceof Error ? value.message : 'Something went wrong.';
  }

  function savedCode(): string {
    try {
      return localStorage.getItem(CODE_KEY) ?? '';
    } catch {
      return '';
    }
  }

  function saveCode(value: string): void {
    try {
      localStorage.setItem(CODE_KEY, value);
    } catch {
      // Private mode: the code is asked again next time.
    }
  }

  function forgetCode(): void {
    try {
      localStorage.removeItem(CODE_KEY);
    } catch {
      // nothing stored
    }
  }

  async function open(value: string): Promise<boolean> {
    try {
      const result = await api.characters(value);
      characters = result.characters;
      code = value;
      saveCode(value);
      step = 'fighters';
      return true;
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'office_code') {
        forgetCode();
        error = value === savedCode() ? '' : messageOf(caught);
      } else {
        error = messageOf(caught);
      }
      return false;
    }
  }

  onMount(() => {
    const saved = savedCode();
    if (saved === '') {
      step = 'code';
      return;
    }
    void open(saved).then((ok) => {
      if (!ok) {
        code = '';
        step = 'code';
      }
    });
  });

  async function submit(): Promise<void> {
    if (busy) return;
    busy = true;
    error = '';
    await open(code);
    busy = false;
  }

  function codeRejected(): void {
    forgetCode();
    code = '';
    error = 'The office code was changed. Enter the new one.';
    step = 'code';
  }

  function changeCode(): void {
    forgetCode();
    code = '';
    error = '';
    step = 'code';
  }

  async function reload(): Promise<void> {
    try {
      characters = (await api.characters(code)).characters;
    } catch {
      codeRejected();
    }
  }
</script>

{#if step === 'start'}
  <div class="boot">Loading room 310…</div>
{:else if step === 'fighters'}
  <FighterSelect
    {code}
    {characters}
    {notice}
    {onJoined}
    onCodeRejected={codeRejected}
    onChangeCode={changeCode}
    onReload={() => void reload()}
  />
{:else}
  <main class="join-shell">
    <div class="join-layout">
      <section class="join-intro" aria-labelledby="join-title">
        <div class="brand">
          <p class="brand-wordmark">Room 310</p>
          <p class="brand-sub">Seat booking</p>
        </div>
        <h1 class="join-title" id="join-title">Find your place.</h1>
        <p class="join-lede">
          Book a seat in the office, for a day or the whole week.
        </p>
        <ul class="join-facts" aria-label="Room facts">
          <li>10 seats</li>
          <li>Monday to Friday</li>
          <li>{openingHoursText()}</li>
        </ul>
      </section>

      <section class="join-card panel">
        {#if notice}
          <p class="notice notice-warning" role="status">{notice}</p>
        {/if}
        <form
          class="form join-form"
          onsubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label class="field">
            <span>Office code</span>
            <input
              type="password"
              autocomplete="current-password"
              bind:value={code}
              required
              disabled={busy}
              placeholder="Office code"
            />
          </label>

          <button class="button button-wide" type="submit" disabled={busy || code === ''}>
            {busy ? 'Checking…' : 'Continue'}
          </button>

          {#if error}
            <p class="notice notice-error" role="alert">{error}</p>
          {/if}
        </form>

        <p class="fine-print">
          Ask someone in the office for the code. No password, no account. The code is asked once on each device.
        </p>
      </section>
    </div>
  </main>
{/if}
