<script lang="ts">
  import { onMount } from 'svelte';
  import { api, setUnauthorizedHandler, type MeData } from './lib/api';
  import Join from './components/Join.svelte';
  import Main from './components/Main.svelte';

  type View = 'loading' | 'join' | 'main' | 'admin';

  // The admin page is only for the office manager: it loads on its own address.
  let AdminView = $state<import('svelte').Component | null>(null);

  let view = $state<View>('loading');
  let session = $state<MeData | null>(null);
  let joinNotice = $state('');

  onMount(() => {
    setUnauthorizedHandler(() => {
      // The device was unlinked or the cookie is gone: back to Join, with a reason.
      if (view !== 'main') return;
      session = null;
      joinNotice = 'You were signed out. Pick your fighter to continue.';
      view = 'join';
    });
    void start();
    return () => setUnauthorizedHandler(null);
  });

  async function start(): Promise<void> {
    if (window.location.pathname.startsWith('/admin')) {
      view = 'admin';
      AdminView = (await import('./components/Admin.svelte')).default as unknown as import('svelte').Component;
      return;
    }
    try {
      session = await api.me();
      view = 'main';
    } catch {
      session = null;
      view = 'join';
    }
  }

  function handleJoined(data: MeData): void {
    session = data;
    joinNotice = '';
    view = 'main';
  }

  function handleSignOut(): void {
    session = null;
    joinNotice = '';
    view = 'join';
  }
</script>

{#if view === 'loading'}
  <div class="boot">Loading room 310…</div>
{:else if view === 'admin'}
  {#if AdminView}<AdminView />{:else}<div class="boot">Loading admin…</div>{/if}
{:else if view === 'join'}
  <Join onJoined={handleJoined} notice={joinNotice} />
{:else if session}
  <Main {session} onSignOut={handleSignOut} />
{/if}
