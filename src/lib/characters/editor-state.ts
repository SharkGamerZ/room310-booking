/**
 * The character editor state machine (task E1): a plain TypeScript reducer with
 * no Svelte and no three.js, so the editor shell, the dev page and vitest all
 * use the same rules.
 *
 * It owns the working draft, 50 undo and redo steps, the dirty guard, reset to
 * the repo default, category and part choices, live validation through
 * `validateLook`, and one banner state for every result the R3 looks store can
 * return (saved, conflict, invalid, rate limited, offline, signed out, stale
 * repo default). The components only render `EditorState` and dispatch events.
 */

import type {
  Category,
  Look,
  SlimIndex,
  SlimPart,
  Slot,
  ValidationIssue,
  ValidationResult,
  WornItem
} from './types';
import type { LooksConflict, ResetResult, SaveResult } from './store';
import { canonicalJson, normalizeLook } from './hash';
import { validateLook } from './validate';
import { SLOTS } from './types';

export const HISTORY_LIMIT = 50;
export const REPO_SCHEMA = '../schema/character-1.schema.json';
/** Tattoos need a colour in the look format; E2's picker can change it. */
export const DEFAULT_TATTOO_COLOR = '#2b2f4a';

// ---------------------------------------------------------------- categories

export type EditorCategoryId =
  | 'body'
  | 'face'
  | 'hair'
  | 'facial-hair'
  | 'tops'
  | 'outerwear'
  | 'bottoms'
  | 'shoes'
  | 'glasses'
  | 'hats'
  | 'jewellery'
  | 'bags'
  | 'tattoos';

export interface EditorCategory {
  id: EditorCategoryId;
  label: string;
  /** Wear slots this category resets and whose parts it lists. */
  slots: readonly Slot[];
  /** Part categories shown in the grid; empty for Body and Face. */
  partCategories: readonly Category[];
}

/** Tabs in spec 9, mapped onto the slots and CATEGORIES of FORMAT.md. */
export const EDITOR_CATEGORIES: readonly EditorCategory[] = [
  { id: 'body', label: 'Body', slots: [], partCategories: [] },
  { id: 'face', label: 'Face', slots: [], partCategories: [] },
  { id: 'hair', label: 'Hair', slots: ['hair'], partCategories: ['hair'] },
  { id: 'facial-hair', label: 'Facial hair', slots: ['beard', 'moustache'], partCategories: ['beard', 'moustache'] },
  { id: 'tops', label: 'Tops', slots: ['top'], partCategories: ['top'] },
  { id: 'outerwear', label: 'Outerwear', slots: ['outer'], partCategories: ['outer'] },
  { id: 'bottoms', label: 'Bottoms', slots: ['bottom'], partCategories: ['bottom'] },
  { id: 'shoes', label: 'Shoes', slots: ['shoes'], partCategories: ['shoes'] },
  { id: 'glasses', label: 'Glasses', slots: ['eyewear'], partCategories: ['eyewear'] },
  { id: 'hats', label: 'Hats and bandanas', slots: ['hat', 'headband'], partCategories: ['hat', 'headband'] },
  {
    id: 'jewellery',
    label: 'Jewellery',
    slots: ['ear-l', 'ear-r', 'nose', 'brow-piercing', 'lip-piercing', 'neck-a', 'neck-b', 'wrist-l', 'wrist-r'],
    partCategories: ['earring', 'piercing', 'neck', 'wrist']
  },
  { id: 'bags', label: 'Bags and extras', slots: ['back', 'waist', 'chest'], partCategories: ['bag', 'belt', 'pin'] },
  { id: 'tattoos', label: 'Tattoos', slots: [], partCategories: ['tattoo'] }
];

export function editorCategory(id: EditorCategoryId): EditorCategory {
  return EDITOR_CATEGORIES.find((category) => category.id === id) ?? EDITOR_CATEGORIES[0];
}

/** Parts of a category from the slim index: live, not deprecated, sorted by name. */
export function partsForCategory(index: SlimIndex, id: EditorCategoryId): SlimPart[] {
  const category = editorCategory(id);
  if (category.partCategories.length === 0) return [];
  return Object.values(index.parts)
    .filter((part) => category.partCategories.includes(part.category) && !part.deprecated)
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------- banners

export type BannerTone = 'info' | 'warning' | 'danger' | 'success';
export type BannerAction = 'keep-mine' | 'use-new-default' | 'use-theirs';

export type BannerKind =
  | 'repo-default'
  | 'saved-override'
  | 'repo-default-changed'
  | 'saved'
  | 'reset'
  | 'swapped'
  | 'conflict'
  | 'invalid'
  | 'rate-limited'
  | 'offline'
  | 'signed-out'
  | 'error';

export interface EditorBanner {
  kind: BannerKind;
  tone: BannerTone;
  message: string;
  actions: BannerAction[];
}

const REPO_DEFAULT_BANNER: EditorBanner = {
  kind: 'repo-default',
  tone: 'info',
  message: 'Using the repo default',
  actions: []
};

const SAVED_OVERRIDE_BANNER: EditorBanner = {
  kind: 'saved-override',
  tone: 'info',
  message: 'Your saved look overrides the repo default',
  actions: []
};

const STALE_BANNER: EditorBanner = {
  kind: 'repo-default-changed',
  tone: 'warning',
  message: 'The repo default changed since you saved',
  actions: ['keep-mine', 'use-new-default']
};

const CONFLICT_BANNER: EditorBanner = {
  kind: 'conflict',
  tone: 'warning',
  message: 'Your look was changed somewhere else. Keep mine to overwrite it, or use theirs to start from that copy.',
  actions: ['keep-mine', 'use-theirs']
};

function failureBanner(
  kind: 'rate-limited' | 'offline' | 'signed-out' | 'error',
  message: string
): EditorBanner {
  const warning = kind === 'rate-limited' || kind === 'offline' || kind === 'signed-out';
  return { kind, tone: warning ? 'warning' : 'danger', message, actions: [] };
}

// ---------------------------------------------------------------- state

export interface EditorInput {
  index: SlimIndex;
  /** The effective look when the editor opens: saved override or repo default. */
  look: Look;
  /** The repo default for my slug. */
  repoDefault: Look;
  /** My saved override, when the store has one. */
  saved?: Look | null;
  /** The store's `isStale()` flag. */
  stale?: boolean;
  historyLimit?: number;
}

export interface EditorState {
  readonly index: SlimIndex;
  /** The working draft. */
  look: Look;
  /** What the draft is compared against: the saved override, else the repo default. */
  base: Look;
  repoDefault: Look;
  saved: Look | null;
  stale: boolean;
  history: Look[];
  future: Look[];
  validation: ValidationResult;
  dirty: boolean;
  saving: boolean;
  conflict: LooksConflict | null;
  /** Transient result of the last save, reset or validation action. */
  notice: EditorBanner | null;
  /** What the banner area renders now. */
  banner: EditorBanner;
  /** True when closing needs a "Discard changes?" confirmation. */
  closePrompt: boolean;
  historyLimit: number;
}

export type EditorEvent =
  | { type: 'edit'; update: (draft: Look) => void; notice?: () => EditorBanner | null }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'reset-all' }
  | { type: 'reset-category'; category: EditorCategoryId }
  | { type: 'revert-saved' }
  | { type: 'save-start' }
  | { type: 'save-result'; result: SaveResult }
  | { type: 'reset-start' }
  | { type: 'reset-result'; result: ResetResult }
  | { type: 'use-theirs'; look: Look | null }
  | { type: 'repo-default'; repoDefault: Look; stale?: boolean }
  | { type: 'dismiss-banner' }
  | { type: 'request-close' }
  | { type: 'cancel-close' };

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function sameLook(a: Look, b: Look): boolean {
  return canonicalJson(normalizeLook(a)) === canonicalJson(normalizeLook(b));
}

function bannerOf(state: Pick<EditorState, 'conflict' | 'notice' | 'stale' | 'saved'>): EditorBanner {
  if (state.conflict) return CONFLICT_BANNER;
  if (state.notice) return state.notice;
  if (state.stale) return STALE_BANNER;
  if (state.saved) return SAVED_OVERRIDE_BANNER;
  return REPO_DEFAULT_BANNER;
}

function finalize(state: EditorState): EditorState {
  const validation = validateLook(state.look, state.index);
  const dirty = !sameLook(state.look, state.base);
  const next: EditorState = { ...state, validation, dirty };
  return { ...next, banner: bannerOf(next) };
}

export function createEditorState(input: EditorInput): EditorState {
  const repoDefault = clone(input.repoDefault);
  const saved = input.saved ? clone(input.saved) : null;
  const look = clone(input.look);
  const state: EditorState = {
    index: input.index,
    look,
    base: saved ? clone(saved) : clone(repoDefault),
    repoDefault,
    saved,
    stale: input.stale ?? false,
    history: [],
    future: [],
    validation: { ok: false, errors: [] },
    dirty: false,
    saving: false,
    conflict: null,
    notice: null,
    banner: REPO_DEFAULT_BANNER,
    closePrompt: false,
    historyLimit: input.historyLimit ?? HISTORY_LIMIT
  };
  return finalize(state);
}

/** Push the current draft on the undo stack and clear redo, keeping at most `historyLimit` steps. */
function pushHistory(state: EditorState): Pick<EditorState, 'history' | 'future'> {
  const history = [...state.history, clone(state.look)];
  if (history.length > state.historyLimit) history.splice(0, history.length - state.historyLimit);
  return { history, future: [] };
}

function commit(state: EditorState, look: Look, notice: EditorBanner | null = null): EditorState {
  if (sameLook(state.look, look)) {
    return finalize({ ...state, look, notice, closePrompt: false });
  }
  return finalize({ ...state, look, notice, closePrompt: false, ...pushHistory(state) });
}

/** Apply a category reset to a draft look (used by the reducer and the tests). */
export function resetCategoryLook(
  look: Look,
  repoDefault: Look,
  categoryId: EditorCategoryId
): void {
  const category = editorCategory(categoryId);
  if (categoryId === 'body') {
    look.body = clone(repoDefault.body);
    return;
  }
  if (categoryId === 'face') {
    look.face = clone(repoDefault.face);
    return;
  }
  if (categoryId === 'tattoos') {
    if (repoDefault.tattoos && repoDefault.tattoos.length > 0) look.tattoos = clone(repoDefault.tattoos);
    else delete look.tattoos;
    return;
  }
  for (const slot of category.slots) {
    const item = repoDefault.wear[slot];
    if (item) look.wear[slot] = clone(item);
    else delete look.wear[slot];
  }
}

/**
 * After a category reset, take off the worn parts of other categories that do not fit with what the
 * reset put back (a default hair under a hat chosen since). Returns the part that caused it, for the notice.
 */
export function dropConflictsAfterReset(
  look: Look,
  categoryId: EditorCategoryId,
  index: SlimIndex
): { restored: SlimPart | null; dropped: SlimPart[] } {
  const slots = new Set<Slot>(editorCategory(categoryId).slots);
  const dropped: SlimPart[] = [];
  let restored: SlimPart | null = null;
  for (const slot of slots) {
    const item = look.wear[slot];
    const part = item ? index.parts[item.id] : undefined;
    if (!part) continue;
    for (const other of conflictingWorn(look, part, index)) {
      const otherSlot = wornSlot(look, other);
      if (!otherSlot || slots.has(otherSlot)) continue;
      delete look.wear[otherSlot];
      dropped.push(other);
      restored ??= part;
    }
  }
  return { restored, dropped };
}

// ---------------------------------------------------------------- parts

export function isPartWorn(look: Look, part: SlimPart): boolean {
  if (part.category === 'tattoo') return (look.tattoos ?? []).some((tattoo) => tattoo.id === part.id);
  if (part.category === 'head') return look.body.head === part.id;
  return Object.values(look.wear).some((item) => item?.id === part.id);
}

/** The slot a worn part occupies, for the colour picker of E2. */
export function wornSlot(look: Look, part: SlimPart): Slot | null {
  for (const slot of SLOTS) {
    if (look.wear[slot]?.id === part.id) return slot;
  }
  return null;
}

/** True when `a` or `b` lists the other (by id or `tag:<name>`) in its `conflicts`; the same rule as validateLook. */
function conflictsWith(a: SlimPart, b: SlimPart): boolean {
  const hit = (from: SlimPart, other: SlimPart) =>
    (from.conflicts ?? []).some(
      (entry) => entry === other.id || (entry.startsWith('tag:') && (other.tags ?? []).includes(entry.slice(4)))
    );
  return hit(a, b) || hit(b, a);
}

/** The worn parts that cannot be worn together with `part` (round 1212: hats and hair that do not fit). */
export function conflictingWorn(look: Look, part: SlimPart, index: SlimIndex): SlimPart[] {
  const found: SlimPart[] = [];
  for (const item of Object.values(look.wear)) {
    const other = item ? index.parts[item.id] : undefined;
    if (other && other.id !== part.id && conflictsWith(part, other) && !found.includes(other)) found.push(other);
  }
  return found;
}

/** Worn parts that `part` cannot join, removed by the swap in `togglePart`: filled by setWorn. */
function setWorn(look: Look, part: SlimPart, slot: Slot, index: SlimIndex, item: WornItem): SlimPart[] {
  const targets = new Set<Slot>([slot, ...(part.occupies ?? [])]);
  const dropped = conflictingWorn(look, part, index);
  for (const [worn, current] of Object.entries(look.wear) as [Slot, WornItem | undefined][]) {
    if (!current) continue;
    if (targets.has(worn)) {
      delete look.wear[worn];
      continue;
    }
    // A one-piece already filling the target slot has to come off too.
    const currentPart = index.parts[current.id];
    if (currentPart?.occupies?.some((extra) => targets.has(extra))) delete look.wear[worn];
    // A part that does not fit with the new one comes off (a tall hair under a new hat).
    else if (dropped.some((other) => other.id === current.id)) delete look.wear[worn];
  }
  look.wear[slot] = item;
  return dropped;
}

/**
 * Toggle a part on or off: place it in its first slot, removing whatever sat
 * there (and a one-piece occupying it), or remove every slot wearing it.
 */
export function togglePart(look: Look, part: SlimPart, index: SlimIndex): SlimPart[] {
  if (part.category === 'head') {
    // Head parts are selected through body.head, never a wear slot.
    look.body.head = part.id as Look['body']['head'];
    return [];
  }
  if (part.category === 'tattoo') {
    const tattoos = look.tattoos ?? [];
    if (tattoos.some((tattoo) => tattoo.id === part.id)) {
      look.tattoos = tattoos.filter((tattoo) => tattoo.id !== part.id);
      if (look.tattoos.length === 0) delete look.tattoos;
    } else {
      const side = part.options?.side?.[0] as 'left' | 'right' | undefined;
      look.tattoos = [...tattoos, { id: part.id, ...(side ? { side } : {}), color: DEFAULT_TATTOO_COLOR }];
    }
    return [];
  }
  if (part.slots.length === 0) return [];
  if (isPartWorn(look, part)) {
    for (const [slot, item] of Object.entries(look.wear) as [Slot, WornItem | undefined][]) {
      if (item?.id === part.id) delete look.wear[slot];
    }
    return [];
  }
  return setWorn(look, part, part.slots[0], index, { id: part.id });
}

/** The notice for a part that came off because the new one does not fit with it. */
export function swapNotice(part: SlimPart, dropped: SlimPart[]): EditorBanner | null {
  if (dropped.length === 0) return null;
  const names = dropped.map((other) => other.name).join(' and ');
  return {
    kind: 'swapped',
    tone: 'info',
    message: `${part.name} does not fit with ${names}, so ${names} came off. Undo to bring it back.`,
    actions: []
  };
}

/** Change one option of the worn item, keeping its colours. */
export function setPartOption(look: Look, part: SlimPart, name: string, value: string): void {
  const item = Object.values(look.wear).find((worn) => worn?.id === part.id);
  if (!item) return;
  item.options = { ...(item.options ?? {}), [name]: value };
}

/** Change one colour channel of the worn item; used by E2's colour picker. */
export function setPartColor(look: Look, part: SlimPart, channel: string, color: string): void {
  const item = Object.values(look.wear).find((worn) => worn?.id === part.id);
  if (!item) return;
  item.colors = { ...(item.colors ?? {}), [channel]: color };
}

// ---------------------------------------------------------------- reducer

function saveResultState(state: EditorState, result: SaveResult): EditorState {
  if (result.ok) {
    const savedLook = clone(result.look);
    const notice: EditorBanner = {
      kind: 'saved',
      tone: 'success',
      message: 'Your character is saved.',
      actions: []
    };
    const moved = !sameLook(state.look, savedLook);
    return finalize({
      ...state,
      saving: false,
      look: savedLook,
      base: savedLook,
      saved: savedLook,
      stale: false,
      conflict: null,
      notice,
      ...(moved ? pushHistory(state) : {})
    });
  }
  if (result.kind === 'conflict') {
    return finalize({ ...state, saving: false, conflict: result.conflict, notice: null });
  }
  if (result.kind === 'invalid') {
    const message = result.errors[0]?.message ?? result.message;
    return finalize({
      ...state,
      saving: false,
      notice: { kind: 'invalid', tone: 'danger', message, actions: [] }
    });
  }
  const kind = result.kind === 'rate_limited' ? 'rate-limited' : result.kind === 'signed_out' ? 'signed-out' : result.kind === 'no_me' ? 'error' : result.kind;
  return finalize({ ...state, saving: false, notice: failureBanner(kind, result.message) });
}

function resetResultState(state: EditorState, result: ResetResult): EditorState {
  if (result.ok) {
    const look = clone(result.look ?? state.repoDefault);
    const notice: EditorBanner = {
      kind: 'reset',
      tone: 'success',
      message: 'Your character is back to the repo default.',
      actions: []
    };
    const moved = !sameLook(state.look, look);
    return finalize({
      ...state,
      saving: false,
      look,
      base: look,
      saved: null,
      stale: false,
      conflict: null,
      notice,
      ...(moved ? pushHistory(state) : {})
    });
  }
  const kind = result.kind === 'rate_limited' ? 'rate-limited' : result.kind === 'signed_out' ? 'signed-out' : result.kind === 'no_me' ? 'error' : result.kind;
  return finalize({ ...state, saving: false, notice: failureBanner(kind, result.message) });
}

export function editorReduce(state: EditorState, event: EditorEvent): EditorState {
  switch (event.type) {
    case 'edit': {
      const draft = clone(state.look);
      event.update(draft);
      return commit(state, draft, event.notice?.() ?? null);
    }
    case 'undo': {
      if (state.history.length === 0) return state;
      const history = [...state.history];
      const look = history.pop() as Look;
      const future = [...state.future, clone(state.look)];
      if (future.length > state.historyLimit) future.splice(0, future.length - state.historyLimit);
      return finalize({ ...state, look, history, future, notice: null });
    }
    case 'redo': {
      if (state.future.length === 0) return state;
      const future = [...state.future];
      const look = future.pop() as Look;
      const history = [...state.history, clone(state.look)];
      if (history.length > state.historyLimit) history.splice(0, history.length - state.historyLimit);
      return finalize({ ...state, look, history, future, notice: null });
    }
    case 'reset-all':
      return commit(state, clone(state.repoDefault));
    case 'reset-category': {
      const draft = clone(state.look);
      resetCategoryLook(draft, state.repoDefault, event.category);
      const { restored, dropped } = dropConflictsAfterReset(draft, event.category, state.index);
      return commit(state, draft, restored ? swapNotice(restored, dropped) : null);
    }
    case 'revert-saved':
      return commit(state, clone(state.saved ?? state.repoDefault));
    case 'save-start':
      return finalize({ ...state, saving: true });
    case 'save-result':
      return saveResultState(state, event.result);
    case 'reset-start':
      return finalize({ ...state, saving: true });
    case 'reset-result':
      return resetResultState(state, event.result);
    case 'use-theirs': {
      const base = event.look ? clone(event.look) : clone(state.repoDefault);
      return commit(
        {
          ...state,
          conflict: null,
          saved: event.look ? clone(event.look) : null,
          stale: false,
          base
        },
        base
      );
    }
    case 'repo-default': {
      const repoDefault = clone(event.repoDefault);
      const saved = state.saved;
      const base = saved ? state.base : clone(repoDefault);
      const look = !saved && !state.dirty ? clone(repoDefault) : state.look;
      return finalize({ ...state, repoDefault, base, look, stale: event.stale ?? state.stale });
    }
    case 'dismiss-banner':
      return finalize({ ...state, notice: null });
    case 'request-close':
      return finalize({ ...state, closePrompt: state.dirty });
    case 'cancel-close':
      return finalize({ ...state, closePrompt: false });
    default:
      return state;
  }
}

// ---------------------------------------------------------------- repo file

/** A repo file: `$schema` first, schema key order, 2-space indent, trailing newline. */
export function repoLookJson(look: Look): string {
  const stored = normalizeLook(look);
  const ordered: Record<string, unknown> = {
    $schema: REPO_SCHEMA,
    version: stored.version,
    id: stored.id,
    name: stored.name
  };
  if (stored.aliases && stored.aliases.length > 0) ordered.aliases = stored.aliases;
  if (stored.github) ordered.github = stored.github;
  ordered.body = {
    height: stored.body.height,
    build: stored.body.build,
    legs: stored.body.legs,
    head: stored.body.head,
    skin: stored.body.skin
  };
  ordered.face = {
    eyes: { style: stored.face.eyes.style, color: stored.face.eyes.color },
    brows: { style: stored.face.brows.style, color: stored.face.brows.color },
    mouth: { style: stored.face.mouth.style, color: stored.face.mouth.color },
    nose: stored.face.nose,
    ...(stored.face.extras && stored.face.extras.length > 0 ? { extras: stored.face.extras } : {})
  };
  const wear: Partial<Record<Slot, WornItem>> = {};
  for (const slot of SLOTS) {
    const item = stored.wear[slot];
    if (item) wear[slot] = item;
  }
  ordered.wear = wear;
  if (stored.tattoos && stored.tattoos.length > 0) ordered.tattoos = stored.tattoos;
  if (stored.mug) ordered.mug = stored.mug;
  if (stored.screen) ordered.screen = stored.screen;
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

/** The file name a copied look would use under characters/<set>/. */
export function repoLookFileName(look: Look): string {
  return `${look.id}.json`;
}

/** Plain words for the first validation issue, for the save footer. */
export function firstValidationMessage(state: EditorState): string | null {
  if (state.validation.ok) return null;
  const issue: ValidationIssue | undefined = state.validation.errors[0];
  return issue ? issue.message : 'This character is not valid yet.';
}
