<script lang="ts">
  /**
   * The admin page: sign-in, the section navigation (rail on the desktop, bar at the bottom of the phone) and one
   * section at a time. Each section is its own lazy chunk, loaded when you open it; the section and the person
   * you act for live in the URL hash (#bookings/p-francesco), and the last section is remembered.
   * The sections: src/components/admin/*.svelte. Shared state and calls: admin/store.svelte.ts.
   */
  import { onMount, type Component } from 'svelte';
  import { SECTIONS, type SectionKey } from '../lib/admin-nav';
  import './admin/admin.css';
  import Confirm from './admin/Confirm.svelte';
  import { admin } from './admin/store.svelte';

  const LOADERS: Record<SectionKey, () => Promise<{ default: unknown }>> = {
    today: () => import('./admin/TodaySection.svelte'),
    bookings: () => import('./admin/BookingsSection.svelte'),
    people: () => import('./admin/PeopleSection.svelte'),
    history: () => import('./admin/HistorySection.svelte'),
    office: () => import('./admin/OfficeSection.svelte'),
    settings: () => import('./admin/SettingsSection.svelte')
  };

  const ICONS: Record<SectionKey, string> = {
    today: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    bookings: '<path d="M9.5 6.5H20M9.5 12H20M9.5 17.5H20"/><path d="m3.5 6.5 1.2 1.2 2.3-2.4M3.5 12l1.2 1.2L7 10.8M3.5 17.5l1.2 1.2 2.3-2.4"/>',
    people: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 5.3a3.5 3.5 0 0 1 0 6.4M18 14.8c2 .7 3.2 2.4 3.5 5.2"/>',
    history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5"/><path d="M3.5 4v4.5H8M12 7.5V12l3 2"/>',
    office: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8.5 20.5h7M12 16.5v4"/>',
    settings: '<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>'
  };

  let code = $state('');
  let current = $state<{ key: SectionKey; View: Component } | null>(null);
  let loadError = $state('');
  let main = $state<HTMLElement | null>(null);
  let first = true;

  const active = $derived(SECTIONS.find((section) => section.key === admin.route.section) ?? SECTIONS[0]);

  onMount(() => {
    void admin.load();
    const stopRouting = admin.startRouting();
    const poll = window.setInterval(() => {
      if (admin.authed && document.visibilityState === 'visible') void admin.loadPresence();
    }, 30000);
    return () => {
      stopRouting();
      window.clearInterval(poll);
      admin.dispose();
    };
  });

  // Load the chunk of the section you open; the old section stays until the new one is ready.
  $effect(() => {
    const key = admin.route.section;
    if (!admin.authed) return;
    let live = true;
    loadError = '';
    LOADERS[key]()
      .then((module) => {
        if (!live) return;
        current = { key, View: module.default as Component };
        if (first) {
          first = false;
        } else {
          window.scrollTo({ top: 0 });
          main?.focus({ preventScroll: true });
        }
      })
      .catch(() => {
        if (live) loadError = 'This section could not be loaded. Check the connection and try again.';
      });
    return () => {
      live = false;
    };
  });

  async function unlock(event: Event): Promise<void> {
    event.preventDefault();
    if (await admin.login(code)) code = '';
  }
</script>

<div class="app-shell admin-shell adm">
  <header class="topbar">
    <div class="brand">
      <h1 class="brand-wordmark">Room 310</h1>
      <p class="brand-sub">Admin</p>
    </div>
    <div class="topbar-actions">
      <a class="link-button" href="/">Back to map</a>
      {#if admin.authed}
        <button class="link-button" type="button" onclick={() => void admin.lock()}>Lock</button>
      {/if}
    </div>
  </header>

  {#if admin.authed === null}
    <section class="panel lock-card">
      <p class="lock-text">Checking admin session…</p>
    </section>
  {:else if !admin.authed}
    <div class="lock-wrap">
      <section class="panel lock-card">
        <h2>Admin code</h2>
        <p class="lock-text">Enter the admin code to book for people, change seats and names, and see the history.</p>
        <form class="lock-form" onsubmit={unlock}>
          <label class="field">
            <span>Admin code</span>
            <input type="password" autocomplete="current-password" bind:value={code} required disabled={admin.busy} />
          </label>
          {#if admin.error}
            <p class="notice notice-error" role="alert">{admin.error}</p>
          {/if}
          <button class="button button-wide" type="submit" disabled={admin.busy}>
            {admin.busy ? 'Checking…' : 'Unlock admin'}
          </button>
        </form>
      </section>
    </div>
  {:else if admin.data}
    <div class="adm-layout">
      <nav class="adm-nav" aria-label="Admin sections">
        {#each SECTIONS as section (section.key)}
          <a href={`#${section.key}`} aria-current={active.key === section.key ? 'page' : undefined}>
            <svg viewBox="0 0 24 24" aria-hidden="true">{@html ICONS[section.key]}</svg>
            <span>{section.label}</span>
            {#if section.key === 'office' && admin.pending > 0}
              <span class="adm-badge" aria-label={`${admin.pending} waiting for approval`}>{admin.pending}</span>
            {/if}
          </a>
        {/each}
      </nav>

      <main class="adm-main" tabindex="-1" bind:this={main} aria-label={active.label}>
        {#if admin.error}
          <p class="notice notice-error global-notice" role="alert">
            <span>{admin.error}</span>
            <button class="notice-close" type="button" aria-label="Dismiss error" onclick={() => (admin.error = '')}>×</button>
          </p>
        {/if}
        {#if loadError}
          <p class="adm-empty"><strong>{loadError}</strong><button class="button button-secondary" type="button" onclick={() => window.location.reload()}>Reload</button></p>
        {:else if current}
          {#key current.key}
            {@const View = current.View}
            <View />
          {/key}
        {:else}
          <p class="adm-hint">Loading {active.label.toLowerCase()}…</p>
        {/if}
      </main>
    </div>
  {/if}
</div>

<Confirm />

{#if admin.notice}
  <div class="toast adm-toast" role="status">{admin.notice}</div>
{/if}

<style>
  .lock-wrap {
    margin-top: 48px;
  }

  .lock-card {
    max-width: 480px;
    margin: 48px auto 0;
    padding: 24px;
  }

  .lock-wrap .lock-card {
    margin-top: 0;
  }

  .lock-card h2 {
    margin: 0;
  }

  .lock-text {
    margin: 8px 0 0;
    color: var(--muted);
    font-size: 14px;
    line-height: 20px;
  }

  .lock-form {
    display: flex;
    flex-direction: column;
    gap: 16px;
    margin-top: 20px;
  }

  .lock-form .button {
    min-height: 48px;
  }

  .adm-main:focus {
    outline: none;
  }
</style>
