<script lang="ts">
  /** Pairing screen: type the display code once; the page then keeps a read-only display token. */
  let { onPaired }: { onPaired: () => void } = $props();

  let code = $state('');
  let error = $state('');
  let busy = $state(false);
  let input = $state<HTMLInputElement | undefined>(undefined);

  $effect(() => {
    input?.focus();
  });

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (busy || code.trim() === '') return;
    busy = true;
    error = '';
    try {
      const response = await fetch('/api/tv/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code })
      });
      if (response.ok) {
        onPaired();
        return;
      }
      const body = (await response.json().catch(() => ({}))) as { message?: string };
      error = body.message ?? 'That did not work. Try again.';
      code = '';
    } catch {
      error = 'No connection. Check the network and try again.';
    } finally {
      busy = false;
      input?.focus();
    }
  }
</script>

<main class="pair">
  <form onsubmit={submit}>
    <p class="brand">Room 310</p>
    <h1>Office display</h1>
    <p class="hint">Type the display code from the admin page. You only need to do this once.</p>
    <input
      bind:this={input}
      bind:value={code}
      type="text"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      inputmode="text"
      aria-label="Display code"
      placeholder="Display code"
    />
    <button type="submit" disabled={busy || code.trim() === ''}>{busy ? 'Checking…' : 'Show the room'}</button>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
  </form>
</main>

<style>
  .pair {
    --u: min(calc(100vw / 1024), calc(100vh / 768));
    display: grid;
    place-items: center;
    width: 100vw;
    height: 100vh;
    background: var(--accent);
    color: var(--on-accent);
    cursor: auto;
  }

  form {
    display: flex;
    flex-direction: column;
    gap: calc(var(--u) * 18);
    width: calc(var(--u) * 640);
    max-width: 90vw;
  }

  .brand {
    margin: 0;
    font-size: calc(var(--u) * 30);
    font-weight: 700;
    opacity: 0.85;
  }

  h1 {
    margin: 0;
    font-size: calc(var(--u) * 84);
    font-weight: 800;
    line-height: 1;
  }

  .hint {
    margin: 0;
    font-size: calc(var(--u) * 28);
    line-height: 1.3;
  }

  input {
    box-sizing: border-box;
    padding: calc(var(--u) * 16) calc(var(--u) * 20);
    border: 0;
    border-radius: calc(var(--u) * 14);
    background: #fff;
    color: var(--ink);
    font: inherit;
    font-size: calc(var(--u) * 40);
    letter-spacing: 0.08em;
  }

  button {
    padding: calc(var(--u) * 16) calc(var(--u) * 20);
    border: 3px solid #fff;
    border-radius: calc(var(--u) * 14);
    background: transparent;
    color: #fff;
    font: inherit;
    font-size: calc(var(--u) * 32);
    font-weight: 800;
  }

  button:disabled {
    opacity: 0.55;
  }

  .error {
    margin: 0;
    padding: calc(var(--u) * 10) calc(var(--u) * 14);
    border-radius: calc(var(--u) * 10);
    background: rgba(0, 0, 0, 0.28);
    font-size: calc(var(--u) * 26);
    font-weight: 700;
  }
</style>
