<script lang="ts" module>
  /** Arguments E2's CharacterPreview receives from the `preview` snippet. */
  export interface PreviewArgs {
    look: import('../../lib/characters/types').Look;
  }

  /** Arguments E2's ColorPicker receives from the `colorPicker` snippet. */
  export interface PickerArgs {
    look: import('../../lib/characters/types').Look;
    part: import('../../lib/characters/types').SlimPart | null;
    slot: import('../../lib/characters/types').Slot | null;
    /** Mutate a draft; the editor records one undo step and revalidates. */
    update: (mutate: (draft: import('../../lib/characters/types').Look) => void) => void;
  }
</script>

<script lang="ts">
  /**
   * "Edit my character" shell (task E1).
   *
   * E4 mounts it after `looks.loadMe()` with:
   *   index, repoDefault, saved={$looks.me?.override ?? null}, stale={$looks.isStale()},
   *   saveMine={$looks.saveMine}, resetMine={$looks.resetMine}, adoptConflict={$looks.adoptConflict},
   *   onClose={() => (editorOpen = false)}.
   *
   * E2 fills the two snippet props; both are optional, so E1 works alone:
   *   preview={previewSnippet}       receives { look }
   *   colorPicker={pickerSnippet}    receives { look, part, slot, update }
   * The `slots={...}` note in the store is not a Svelte `<slot>`: snippets are
   * the Svelte 5 replacement and keep both tasks in separate files.
   */
  import { devMode } from '../../lib/characters/dev-flag';
  import { onDestroy, onMount, untrack } from 'svelte';
  import type { Snippet } from 'svelte';
  import CategoryTabs from './CategoryTabs.svelte';
  import PartGrid from './PartGrid.svelte';
  import {
    DEFAULT_TATTOO_COLOR,
    createEditorState,
    editorCategory,
    editorReduce,
    firstValidationMessage,
    isPartWorn,
    partsForCategory,
    repoLookFileName,
    repoLookJson,
    setPartOption,
    swapNotice,
    togglePart,
    wornSlot,
    type EditorCategoryId,
    type EditorEvent,
    type EditorState
  } from '../../lib/characters/editor-state';
  import {
    BROW_STYLES,
    BUILDS,
    EYE_STYLES,
    FACE_EXTRAS,
    HEAD_SHAPES,
    LEG_LENGTHS,
    MOUTH_STYLES,
    NOSE_STYLES,
    type BrowStyle,
    type Build,
    type EyeStyle,
    type FaceExtra,
    type HeadShape,
    type LegLength,
    type Look,
    type MouthStyle,
    type NoseStyle,
    type SlimIndex,
    type SlimPart,
    type Slot
  } from '../../lib/characters/types';
  import type { ResetResult, SaveResult } from '../../lib/characters/store';

  const dev = devMode();

  let {
    index,
    repoDefault,
    saved = null,
    stale = false,
    setName = 'room310',
    saveMine,
    resetMine = null,
    adoptConflict = null,
    onClose = null,
    preview = null,
    colorPicker = null
  }: {
    /** The slim parts index (`/room3d/habbo/parts/index.slim.json`). */
    index: SlimIndex;
    /** The repo default for my slug, from the looks store. */
    repoDefault: Look;
    /** My saved override, or null when I use the repo default. */
    saved?: Look | null;
    /** `looks.isStale()`: the repo default changed since my save. */
    stale?: boolean;
    /** Active set folder under characters/, for the copy dialog. */
    setName?: string;
    saveMine: (look: Look, options?: { overwrite?: boolean }) => Promise<SaveResult>;
    resetMine?: (() => Promise<ResetResult>) | null;
    adoptConflict?: (() => void) | null;
    onClose?: (() => void) | null;
    preview?: Snippet<[PreviewArgs]> | null;
    colorPicker?: Snippet<[PickerArgs]> | null;
  } = $props();

  let state = $state.raw<EditorState>(
    untrack(() => createEditorState({ index, look: saved ?? repoDefault, repoDefault, saved, stale }))
  );
  let category = $state<EditorCategoryId>('hair');
  let copyOpen = $state(false);
  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | null = null;
  let closeButton = $state<HTMLButtonElement | null>(null);

  const currentCategory = $derived(editorCategory(category));
  const parts = $derived(partsForCategory(index, category));
  const worn = $derived(
    new Set<string>([
      ...Object.values(state.look.wear)
        .map((item) => item?.id)
        .filter((id): id is string => !!id),
      ...(state.look.tattoos ?? []).map((tattoo) => tattoo.id)
    ])
  );
  const selectedPart = $derived(parts.find((part) => isPartWorn(state.look, part)) ?? null);
  const selectedSlot = $derived(selectedPart ? wornSlot(state.look, selectedPart) : null);
  const canUndo = $derived(state.history.length > 0);
  const canRedo = $derived(state.future.length > 0);
  const saveDisabled = $derived(!state.validation.ok || state.saving);

  onMount(() => {
    closeButton?.focus();
  });

  onDestroy(() => {
    if (copyTimer !== null) clearTimeout(copyTimer);
  });

  function dispatch(event: EditorEvent): void {
    state = editorReduce(state, event);
  }

  function update(mutate: (draft: Look) => void): void {
    dispatch({ type: 'edit', update: mutate });
  }

  function toggle(part: SlimPart): void {
    let dropped: SlimPart[] = [];
    dispatch({
      type: 'edit',
      update: (draft) => {
        dropped = togglePart(draft, part, index);
      },
      notice: () => swapNotice(part, dropped)
    });
  }

  function chooseOption(name: string, value: string): void {
    const part = selectedPart;
    if (!part) return;
    if (part.category === 'tattoo') {
      dispatch({
        type: 'edit',
        update: (draft) => {
          const tattoo = (draft.tattoos ?? []).find((entry) => entry.id === part.id);
          if (tattoo) tattoo.side = value as 'left' | 'right';
        }
      });
      return;
    }
    dispatch({ type: 'edit', update: (draft) => setPartOption(draft, part, name, value) });
  }

  function optionValue(name: string): string {
    const part = selectedPart;
    if (!part) return '';
    if (part.category === 'tattoo') {
      return (state.look.tattoos ?? []).find((entry) => entry.id === part.id)?.side ?? part.options?.[name]?.[0] ?? '';
    }
    const item = Object.values(state.look.wear).find((entry) => entry?.id === part.id);
    return item?.options?.[name] ?? part.options?.[name]?.[0] ?? '';
  }

  function optionLabel(name: string): string {
    return name.charAt(0).toUpperCase() + name.slice(1);
  }

  function setHeight(value: string): void {
    const height = Math.round(Number(value) * 100) / 100;
    if (!Number.isFinite(height)) return;
    dispatch({ type: 'edit', update: (draft) => { draft.body.height = height; } });
  }

  function setBuild(value: Build): void {
    dispatch({ type: 'edit', update: (draft) => { draft.body.build = value; } });
  }

  function setLegs(value: LegLength): void {
    dispatch({ type: 'edit', update: (draft) => { draft.body.legs = value; } });
  }

  function setHead(value: HeadShape): void {
    dispatch({ type: 'edit', update: (draft) => { draft.body.head = value; } });
  }

  function setEyes(value: EyeStyle): void {
    dispatch({ type: 'edit', update: (draft) => { draft.face.eyes.style = value; } });
  }

  function setBrows(value: BrowStyle): void {
    dispatch({ type: 'edit', update: (draft) => { draft.face.brows.style = value; } });
  }

  function setMouth(value: MouthStyle): void {
    dispatch({ type: 'edit', update: (draft) => { draft.face.mouth.style = value; } });
  }

  function setNose(value: NoseStyle): void {
    dispatch({ type: 'edit', update: (draft) => { draft.face.nose = value; } });
  }

  function toggleExtra(extra: FaceExtra): void {
    dispatch({
      type: 'edit',
      update: (draft) => {
        const extras = draft.face.extras ?? [];
        draft.face.extras = extras.includes(extra) ? extras.filter((value) => value !== extra) : [...extras, extra];
      }
    });
  }

  function requestClose(): void {
    if (!state.dirty) {
      onClose?.();
      return;
    }
    dispatch({ type: 'request-close' });
  }

  function discardClose(): void {
    dispatch({ type: 'cancel-close' });
    onClose?.();
  }

  async function save(overwrite = false): Promise<void> {
    if (state.saving || !state.validation.ok) return;
    dispatch({ type: 'save-start' });
    try {
      const result = await saveMine(state.look, overwrite ? { overwrite: true } : undefined);
      dispatch({ type: 'save-result', result });
    } catch (error) {
      dispatch({
        type: 'save-result',
        result: {
          ok: false,
          kind: 'error',
          message: error instanceof Error ? error.message : 'Saving failed. Try again.'
        }
      });
    }
  }

  async function useNewDefault(): Promise<void> {
    if (!resetMine || state.saving) return;
    dispatch({ type: 'reset-start' });
    try {
      const result = await resetMine();
      dispatch({ type: 'reset-result', result });
    } catch (error) {
      dispatch({
        type: 'reset-result',
        result: {
          ok: false,
          kind: 'error',
          message: error instanceof Error ? error.message : 'The reset failed. Try again.'
        }
      });
    }
  }

  function useTheirs(): void {
    adoptConflict?.();
    dispatch({ type: 'use-theirs', look: state.conflict?.look ?? null });
  }

  function runBannerAction(action: 'keep-mine' | 'use-new-default' | 'use-theirs'): void {
    if (action === 'use-new-default') void useNewDefault();
    else if (action === 'use-theirs') useTheirs();
    else void save(!!state.conflict);
  }

  async function copyRepoJson(): Promise<void> {
    const text = repoLookJson(state.look);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // HTTP or a denied clipboard still gets a best-effort copy.
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    copied = true;
    if (copyTimer !== null) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => (copied = false), 2000);
  }

  function downloadRepoJson(): void {
    const blob = new Blob([repoLookJson(state.look)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = repoLookFileName(state.look);
    link.click();
    URL.revokeObjectURL(url);
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    if (copyOpen) {
      copyOpen = false;
      return;
    }
    if (state.closePrompt) {
      dispatch({ type: 'cancel-close' });
      return;
    }
    requestClose();
  }

  function beforeUnload(event: BeforeUnloadEvent): void {
    if (!state.dirty) return;
    event.preventDefault();
    event.returnValue = '';
  }
</script>

<svelte:window onkeydown={onKeydown} onbeforeunload={beforeUnload} />

<div class="ce-scrim">
  <div class="editor" role="dialog" aria-modal="true" aria-labelledby="ce-title">
    <header class="head">
      <div class="title">
        <p class="kicker">Your character</p>
        <h2 id="ce-title">Edit my character</h2>
      </div>
      <button bind:this={closeButton} type="button" class="icon" aria-label="Close editor" onclick={requestClose}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
          <path d="m6 6 12 12M18 6 6 18" />
        </svg>
      </button>
    </header>

    <div class="body">
      <div class="stage">
        <div class="preview" aria-label="Character preview">
          {#if preview}
            {@render preview({ look: state.look })}
          {:else}
            <div class="preview-empty">
              <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" aria-hidden="true">
                <circle cx="12" cy="5.5" r="2.5" />
                <path d="M12 8v6m0 0-3 7m3-7 3 7M7 11l5-2 5 2" />
              </svg>
              <p><b>3D preview</b></p>
              <p class="dim">E2 mounts the room renderer in this slot.</p>
            </div>
          {/if}
        </div>

        <div class="banner {state.banner.tone}" role={state.banner.tone === 'danger' ? 'alert' : 'status'} aria-live="polite">
          <p>{state.banner.message}</p>
          {#if state.banner.actions.length > 0}
            <div class="banner-actions">
              {#each state.banner.actions as action}
                <button type="button" class="ui-btn" disabled={state.saving} onclick={() => runBannerAction(action)}>
                  {action === 'keep-mine' ? 'Keep mine' : action === 'use-new-default' ? 'Use the new starting look' : 'Use theirs'}
                </button>
              {/each}
            </div>
          {/if}
        </div>
      </div>

      <div class="work">
        <CategoryTabs selected={category} onSelect={(id) => (category = id)} />
        <div id="ce-panel" class="panel" role="tabpanel" aria-labelledby={`ce-tab-${category}`}>
          {#if category === 'body'}
            <section class="pane" aria-label="Body">
              <h3>Body</h3>
              <label class="field">
                <span>Height <b>{state.look.body.height.toFixed(2)} m</b></span>
                <input
                  type="range"
                  min="1.4"
                  max="2.1"
                  step="0.01"
                  value={state.look.body.height}
                  disabled={state.saving}
                  oninput={(event) => setHeight(event.currentTarget.value)}
                />
              </label>
              <div class="two">
                <label class="field">
                  <span>Build</span>
                  <select value={state.look.body.build} disabled={state.saving} onchange={(event) => setBuild(event.currentTarget.value as Build)}>
                    {#each BUILDS as value}<option value={value}>{value}</option>{/each}
                  </select>
                </label>
                <label class="field">
                  <span>Legs</span>
                  <select value={state.look.body.legs} disabled={state.saving} onchange={(event) => setLegs(event.currentTarget.value as LegLength)}>
                    {#each LEG_LENGTHS as value}<option value={value}>{value}</option>{/each}
                  </select>
                </label>
                <label class="field">
                  <span>Head shape</span>
                  <select value={state.look.body.head} disabled={state.saving} onchange={(event) => setHead(event.currentTarget.value as HeadShape)}>
                    {#each HEAD_SHAPES as value}<option value={value}>{value}</option>{/each}
                  </select>
                </label>
                <div class="field skin">
                  <span>Skin</span>
                  <span class="swatch-line"><i style:background={state.look.body.skin}></i>{state.look.body.skin}</span>
                </div>
              </div>
              <p class="note">Skin tones and every other colour come from the E2 palette.</p>
            </section>
          {:else if category === 'face'}
            <section class="pane" aria-label="Face">
              <h3>Face</h3>
              <div class="face-row">
                <span class="lbl">Eyes</span>
                <div class="chips" role="group" aria-label="Eye style">
                  {#each EYE_STYLES as value}
                    <button type="button" class="chip" aria-pressed={state.look.face.eyes.style === value} class:on={state.look.face.eyes.style === value} disabled={state.saving} onclick={() => setEyes(value)}>{value}</button>
                  {/each}
                </div>
                <i class="dot" style:background={state.look.face.eyes.color} aria-label={`Eye colour ${state.look.face.eyes.color}`}></i>
              </div>
              <div class="face-row">
                <span class="lbl">Brows</span>
                <div class="chips" role="group" aria-label="Brow style">
                  {#each BROW_STYLES as value}
                    <button type="button" class="chip" aria-pressed={state.look.face.brows.style === value} class:on={state.look.face.brows.style === value} disabled={state.saving} onclick={() => setBrows(value)}>{value}</button>
                  {/each}
                </div>
                <i class="dot" style:background={state.look.face.brows.color} aria-label={`Brow colour ${state.look.face.brows.color}`}></i>
              </div>
              <div class="face-row">
                <span class="lbl">Mouth</span>
                <div class="chips" role="group" aria-label="Mouth style">
                  {#each MOUTH_STYLES as value}
                    <button type="button" class="chip" aria-pressed={state.look.face.mouth.style === value} class:on={state.look.face.mouth.style === value} disabled={state.saving} onclick={() => setMouth(value)}>{value}</button>
                  {/each}
                </div>
                <i class="dot" style:background={state.look.face.mouth.color} aria-label={`Mouth colour ${state.look.face.mouth.color}`}></i>
              </div>
              <div class="face-row">
                <span class="lbl">Nose</span>
                <div class="chips" role="group" aria-label="Nose style">
                  {#each NOSE_STYLES as value}
                    <button type="button" class="chip" aria-pressed={state.look.face.nose === value} class:on={state.look.face.nose === value} disabled={state.saving} onclick={() => setNose(value)}>{value}</button>
                  {/each}
                </div>
              </div>
              <div class="face-row">
                <span class="lbl">Extras</span>
                <div class="chips" role="group" aria-label="Face extras">
                  {#each FACE_EXTRAS as value}
                    <button type="button" class="chip" aria-pressed={(state.look.face.extras ?? []).includes(value)} class:on={(state.look.face.extras ?? []).includes(value)} disabled={state.saving} onclick={() => toggleExtra(value)}>{value}</button>
                  {/each}
                </div>
              </div>
              <p class="note">Face colours stay as they are until E2's picker lands.</p>
            </section>
          {:else}
            <section class="pane" aria-label={currentCategory.label}>
              <h3>{currentCategory.label}</h3>
              <PartGrid {parts} {worn} {category} onToggle={toggle} disabled={state.saving} />
              {#if selectedPart}
                <div class="part-detail">
                  <div class="pd-head">
                    <h4>{selectedPart.name}</h4>
                    <button type="button" class="ui-link" disabled={state.saving} onclick={() => selectedPart && toggle(selectedPart)}>Remove</button>
                  </div>
                  {#if selectedPart.options}
                    <div class="two opts">
                      {#each Object.entries(selectedPart.options) as [name, values]}
                        <label class="field">
                          <span>{optionLabel(name)}</span>
                          <select
                            value={optionValue(name)}
                            disabled={state.saving}
                            onchange={(event) => chooseOption(name, event.currentTarget.value)}
                          >
                            {#each values as value}<option value={value}>{value}</option>{/each}
                          </select>
                        </label>
                      {/each}
                    </div>
                  {/if}
                  <p class="channels">
                    {#if Object.keys(selectedPart.channels).length > 0}
                      Colours: {Object.entries(selectedPart.channels).map(([channel, info]) => info.label ?? channel).join(' · ')}
                    {:else}
                      {selectedPart.category === 'tattoo' ? `Colour ${DEFAULT_TATTOO_COLOR}` : 'No colours'}
                    {/if}
                  </p>
                </div>
              {/if}
            </section>
          {/if}
        </div>

        {#if colorPicker}
          {@render colorPicker({ look: state.look, part: selectedPart, slot: selectedSlot, update })}
        {:else}
          <p class="e2-note">Colour picker (E2) mounts here. Parts use their saved colours for now.</p>
        {/if}

        <div class="links">
          <button type="button" class="ui-link" disabled={!state.dirty || state.saving} onclick={() => dispatch({ type: 'revert-saved' })}>Revert to saved</button>
          <button type="button" class="ui-link" disabled={state.saving} onclick={() => dispatch({ type: 'reset-category', category })}>Reset {currentCategory.label.toLowerCase()}</button>
          <button type="button" class="ui-link" disabled={state.saving} onclick={() => dispatch({ type: 'reset-all' })}>Reset to starting look</button>
          {#if dev}<button type="button" class="ui-link" onclick={() => (copyOpen = true)}>Copy as repo file</button>{/if}
        </div>
      </div>
    </div>

    <footer class="foot">
      <p class="status" class:bad={!state.validation.ok} aria-live="polite">
        {#if state.validation.ok}
          {#if dev}{state.validation.bytes} / 4096 bytes · {state.validation.tris} / 3600 triangles{/if}
        {:else}
          {firstValidationMessage(state)}
        {/if}
      </p>
      <div class="foot-main">
        <button type="button" class="ui-btn undo" disabled={!canUndo || state.saving} onclick={() => dispatch({ type: 'undo' })}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M9 7 4 12l5 5M4 12h10a6 6 0 0 1 0 12" transform="translate(0 -3)" />
          </svg>
          Undo
        </button>
        <button type="button" class="ui-btn undo" disabled={!canRedo || state.saving} onclick={() => dispatch({ type: 'redo' })}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m15 7 5 5-5 5M20 12H10a6 6 0 0 0 0 12" transform="translate(0 -3)" />
          </svg>
          Redo
        </button>
        <button type="button" class="ui-btn primary save" disabled={saveDisabled} onclick={() => void save()}>
          {state.saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </footer>
  </div>
</div>

{#if state.closePrompt}
  <div class="prompt-scrim">
    <div class="prompt" role="alertdialog" aria-modal="true" aria-labelledby="ce-discard-title" aria-describedby="ce-discard-text">
      <h3 id="ce-discard-title">Discard changes?</h3>
      <p id="ce-discard-text">You have unsaved changes. Closing the editor now loses them.</p>
      <div class="prompt-actions">
        <button type="button" class="ui-btn" onclick={() => dispatch({ type: 'cancel-close' })}>Keep editing</button>
        <button type="button" class="ui-btn danger" onclick={discardClose}>Discard changes</button>
      </div>
    </div>
  </div>
{/if}

{#if copyOpen}
  <div class="prompt-scrim">
    <div class="copy" role="dialog" aria-modal="true" aria-labelledby="ce-copy-title">
      <div class="copy-head">
        <div>
          <p class="kicker">For a pull request</p>
          <h3 id="ce-copy-title">Copy as repo file</h3>
        </div>
        <button type="button" class="icon" aria-label="Close copy panel" onclick={() => (copyOpen = false)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
      </div>
      <div class="json-wrap">
        <pre>{repoLookJson(state.look)}</pre>
      </div>
      <div class="copy-actions">
        <button type="button" class="ui-btn primary" onclick={() => void copyRepoJson()}>{copied ? 'Copied' : 'Copy JSON'}</button>
        <button type="button" class="ui-btn" onclick={downloadRepoJson}>Download {repoLookFileName(state.look)}</button>
      </div>
      <ol class="how">
        <li>Save it as <code>characters/{setName}/{repoLookFileName(state.look)}</code> in the repo.</li>
        <li>Open a pull request with the file and one render.</li>
        <li>This app keeps your saved look; the file is the reviewable source.</li>
      </ol>
    </div>
  </div>
{/if}

<style>
  .ce-scrim {
    position: fixed;
    inset: 0;
    z-index: 80;
    display: flex;
    background: var(--scrim);
  }
  .editor {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100vh;
    height: 100dvh;
    background: var(--raised);
    color: var(--ink);
    overflow: hidden;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex: none;
    padding: 10px 16px;
    border-bottom: 1px solid var(--line);
  }
  .kicker {
    margin: 0;
    color: var(--muted);
    font: 700 10px/13px var(--font-sans);
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .head h2 {
    margin: 0;
    font: 650 20px/26px var(--font-serif);
  }
  .icon {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    flex: none;
    padding: 0;
    border: 1px solid var(--line-strong);
    border-radius: 999px;
    background: var(--surface);
    color: var(--ink);
    cursor: pointer;
  }
  .icon:hover {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .body {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }
  .stage {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: none;
    padding: 12px 16px 6px;
  }
  .preview {
    display: grid;
    place-items: center;
    height: 26dvh;
    min-height: 148px;
    max-height: 280px;
    overflow: hidden;
    border: 1px dashed var(--line-strong);
    border-radius: 14px;
    background:
      linear-gradient(var(--past-stripe) 1px, transparent 1px) 0 0 / 100% 24px,
      var(--surface-2);
    color: var(--muted);
  }
  .preview-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 8px;
    text-align: center;
  }
  .preview-empty p {
    margin: 0;
    font: 600 13px/18px var(--font-sans);
    color: var(--ink);
  }
  .preview-empty .dim {
    color: var(--muted);
    font-weight: 400;
    font-size: 12px;
  }
  .banner {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px 12px;
    border: 1px solid var(--line-strong);
    border-left-width: 4px;
    border-radius: 10px;
    background: var(--surface);
    font-size: 13px;
    line-height: 18px;
  }
  .banner p {
    margin: 0;
  }
  .banner.info {
    border-left-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent-soft-ink);
  }
  .banner.success {
    border-left-color: var(--success);
    background: var(--success-soft);
    color: var(--success);
  }
  .banner.warning {
    border-left-color: var(--gold);
    background: var(--gold-soft);
    color: var(--gold-ink);
  }
  .banner.danger {
    border-left-color: var(--danger);
    background: var(--danger-soft);
    color: var(--danger);
  }
  .banner-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .banner-actions .ui-btn {
    min-height: 44px;
    padding: 0 12px;
    font-size: 13px;
  }
  .work {
    display: flex;
    flex-direction: column;
    gap: 10px;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 6px 16px 16px;
  }
  .panel {
    min-width: 0;
  }
  .pane h3 {
    margin: 0 0 10px;
    font: 650 16px/22px var(--font-sans);
  }
  .pane {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .two {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .field {
    gap: 4px;
    font-size: 12px;
  }
  .field > span {
    display: flex;
    justify-content: space-between;
    gap: 8px;
  }
  .field input[type='range'] {
    min-height: 44px;
    padding: 0;
    accent-color: var(--accent);
  }
  .field select {
    min-height: 44px;
    font-size: 14px;
  }
  .skin .swatch-line {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface-2);
    color: var(--muted);
    font: 500 12px/16px var(--font-mono);
  }
  .swatch-line i {
    width: 22px;
    height: 22px;
    border: 1px solid var(--line-strong);
    border-radius: 50%;
  }
  .note,
  .e2-note {
    margin: 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 17px;
  }
  .e2-note {
    padding: 10px 12px;
    border: 1px dashed var(--line-strong);
    border-radius: 10px;
    background: var(--surface-2);
  }
  .face-row {
    display: grid;
    grid-template-columns: 56px minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
  }
  .lbl {
    color: var(--muted);
    font: 600 11px/14px var(--font-sans);
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .chip {
    min-height: 44px;
    padding: 0 10px;
    border: 1px solid var(--line-strong);
    border-radius: 999px;
    background: var(--surface);
    color: var(--ink);
    font: 600 12px/16px var(--font-sans);
    cursor: pointer;
  }
  .chip:hover:not(:disabled) {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .chip.on {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent-soft-ink);
    box-shadow: inset 0 0 0 1px var(--accent);
  }
  .chip:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .dot {
    width: 14px;
    height: 14px;
    border: 1px solid var(--line-strong);
    border-radius: 50%;
  }
  .part-detail {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--surface);
  }
  .pd-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .pd-head h4 {
    margin: 0;
    font: 650 14px/19px var(--font-sans);
  }
  .pd-head .ui-link {
    min-height: 44px;
    padding: 0;
    color: var(--danger);
  }
  .opts {
    gap: 8px;
  }
  .channels {
    margin: 0;
    color: var(--muted);
    font: 500 12px/16px var(--font-sans);
  }
  .links {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 12px;
    padding-top: 2px;
  }
  .links .ui-link {
    padding: 0;
  }
  .foot {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 16px calc(8px + env(safe-area-inset-bottom));
    border-top: 1px solid var(--line);
    background: var(--raised);
  }
  .status {
    margin: 0;
    color: var(--muted);
    font: 500 11px/15px var(--font-mono);
  }
  .status.bad {
    color: var(--danger);
    font-family: var(--font-sans);
    font-size: 12px;
  }
  .foot-main {
    display: flex;
    gap: 8px;
  }
  .foot-main .undo {
    flex: none;
    padding: 0 12px;
  }
  .foot-main .save {
    flex: 1;
    min-width: 120px;
  }
  .prompt-scrim {
    position: fixed;
    inset: 0;
    z-index: 90;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: var(--scrim);
  }
  .prompt {
    width: min(420px, 100%);
    padding: 20px;
    border: 1px solid var(--line);
    border-radius: 18px;
    background: var(--raised);
    box-shadow: var(--shadow-pop);
  }
  .prompt h3 {
    margin: 0 0 8px;
    font: 650 20px/26px var(--font-serif);
  }
  .prompt p {
    margin: 0;
    color: var(--muted);
    font-size: 14px;
    line-height: 20px;
  }
  .prompt-actions {
    display: flex;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 16px;
  }
  .copy {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: min(720px, 100%);
    max-height: calc(100dvh - 32px);
    padding: 18px;
    border: 1px solid var(--line);
    border-radius: 18px;
    background: var(--raised);
    box-shadow: var(--shadow-pop);
  }
  .copy-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }
  .copy-head h3 {
    margin: 0;
    font: 650 20px/26px var(--font-serif);
  }
  .copy pre {
    margin: 0;
    padding: 12px;
    overflow: auto;
    min-height: 120px;
    max-height: 46dvh;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface-2);
    color: var(--ink);
    font: 12px/18px var(--font-mono);
    white-space: pre;
  }
  .json-wrap {
    min-height: 120px;
    max-height: 46dvh;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface-2);
  }
  .json-wrap pre {
    min-height: 0;
    max-height: none;
    border: 0;
    border-radius: 0;
    background: none;
  }
  .copy-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .how {
    margin: 0;
    padding-left: 18px;
    color: var(--muted);
    font-size: 13px;
    line-height: 19px;
  }
  .how code {
    font-family: var(--font-mono);
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  @media (min-width: 900px) {
    .ce-scrim {
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .editor {
      width: min(1180px, 100%);
      height: min(900px, calc(100dvh - 48px));
      border: 1px solid var(--line);
      border-radius: 22px;
      box-shadow: var(--shadow-pop);
    }
    .head {
      padding: 12px 20px;
    }
    .head h2 {
      font-size: 22px;
      line-height: 28px;
    }
    .body {
      flex-direction: row;
      overflow: hidden;
    }
    .stage {
      width: 38%;
      max-width: 440px;
      padding: 16px;
      border-right: 1px solid var(--line);
    }
    .preview {
      flex: 1;
      height: auto;
      min-height: 0;
      max-height: none;
    }
    .work {
      padding: 14px 20px 18px;
    }
    .foot {
      padding: 10px 20px calc(10px + env(safe-area-inset-bottom));
    }
    .foot-main {
      justify-content: flex-end;
    }
    .foot-main .save {
      flex: 0 0 220px;
    }
    .foot .status {
      text-align: right;
    }
    .copy pre {
      max-height: 52dvh;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .chip,
    .icon {
      transition: none;
    }
  }
</style>
