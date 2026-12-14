import { describe, expect, it } from 'vitest';
import { BASE_LOOK } from './fixtures/looks';
import { FIXTURE_INDEX } from './fixtures/slim-index';
import {
  DEFAULT_TATTOO_COLOR,
  conflictingWorn,
  createEditorState,
  dropConflictsAfterReset,
  editorReduce,
  isPartWorn,
  partsForCategory,
  repoLookJson,
  repoLookFileName,
  resetCategoryLook,
  setPartOption,
  swapNotice,
  togglePart,
  wornSlot,
  type EditorEvent,
  type EditorState
} from './editor-state';
import { normalizeLook } from './hash';
import type { Look } from './types';

/** A stored look: no repo-only fields, so the validator accepts it for D1. */
function stored(look: Look = BASE_LOOK as unknown as Look): Look {
  const copy = JSON.parse(JSON.stringify(look)) as Look;
  delete copy.$schema;
  delete copy.github;
  return copy;
}

function start(overrides: Partial<Parameters<typeof createEditorState>[0]> = {}): EditorState {
  const repoDefault = stored();
  return createEditorState({
    index: FIXTURE_INDEX,
    repoDefault,
    look: repoDefault,
    saved: null,
    ...overrides
  });
}

function send(state: EditorState, ...events: EditorEvent[]): EditorState {
  return events.reduce((current, event) => editorReduce(current, event), state);
}

function editHairColor(state: EditorState): EditorState {
  return send(state, {
    type: 'edit',
    update: (draft) => {
      draft.wear.hair = { id: 'short-crop', colors: { main: '#111111' } };
    }
  });
}

describe('editor state: draft, undo and redo', () => {
  it('starts clean and valid on a repo default, with the repo default banner', () => {
    const state = start();
    expect(state.validation.ok).toBe(true);
    expect(state.dirty).toBe(false);
    expect(state.banner.kind).toBe('repo-default');
    expect(state.banner.message).toBe('Using the starting look');
    expect(state.history).toHaveLength(0);
  });

  it('marks an edit dirty and undoes and redoes it', () => {
    const state = start();
    const edited = editHairColor(state);
    expect(edited.dirty).toBe(true);
    expect(edited.history).toHaveLength(1);
    expect(edited.look.wear.hair?.colors?.main).toBe('#111111');

    const undone = send(edited, { type: 'undo' });
    expect(undone.dirty).toBe(false);
    expect(undone.look.wear.hair?.colors?.main).toBe('#4d3427');
    expect(undone.future).toHaveLength(1);

    const redone = send(undone, { type: 'redo' });
    expect(redone.dirty).toBe(true);
    expect(redone.look.wear.hair?.colors?.main).toBe('#111111');
    expect(redone.future).toHaveLength(0);
  });

  it('undo does nothing at the bottom of the stack', () => {
    const state = start();
    expect(send(state, { type: 'undo' })).toBe(state);
    expect(send(state, { type: 'redo' })).toBe(state);
  });

  it('keeps at most the configured number of undo steps', () => {
    const state = start({ historyLimit: 2 });
    const first = editHairColor(state);
    const second = send(first, { type: 'edit', update: (draft) => { draft.body.height = 1.8; } });
    const third = send(second, { type: 'edit', update: (draft) => { draft.body.height = 1.9; } });
    expect(third.history).toHaveLength(2);
    const undone = send(third, { type: 'undo' }, { type: 'undo' }, { type: 'undo' });
    expect(undone.look.body.height).toBe(1.75);
  });
});

describe('editor state: dirty guard and reset', () => {
  it('asks before closing only when there are unsaved changes', () => {
    const clean = start();
    expect(send(clean, { type: 'request-close' }).closePrompt).toBe(false);

    const dirty = editHairColor(clean);
    const asking = send(dirty, { type: 'request-close' });
    expect(asking.closePrompt).toBe(true);
    expect(send(asking, { type: 'cancel-close' }).closePrompt).toBe(false);
  });

  it('resets to the repo default and can undo the reset', () => {
    const saved = stored();
    saved.wear.hair = { id: 'swept-back-bun', colors: { main: '#222222' } };
    const repoDefault = stored();
    const state = start({ look: saved, saved, repoDefault });
    const edited = editHairColor(state);
    const reset = send(edited, { type: 'reset-all' });
    expect(reset.look).toEqual(repoDefault);
    expect(reset.dirty).toBe(true);
    expect(reset.look.wear.hair?.id).toBe('short-crop');

    const undone = send(reset, { type: 'undo' });
    expect(undone.look.wear.hair?.colors?.main).toBe('#111111');
  });

  it('reverts to the saved look', () => {
    const saved = stored();
    saved.wear.hair = { id: 'swept-back-bun', colors: { main: '#222222' } };
    const repoDefault = stored();
    const state = start({ look: saved, saved, repoDefault });
    const edited = editHairColor(state);
    const reverted = send(edited, { type: 'revert-saved' });
    expect(reverted.dirty).toBe(false);
    expect(reverted.look.wear.hair?.id).toBe('swept-back-bun');
  });

  it('resets one category to the repo default', () => {
    const repoDefault = stored();
    const draft = stored();
    draft.wear.hair = { id: 'swept-back-bun' };
    draft.wear.shoes = { id: 'sneakers-low', colors: { main: '#000000' } };
    resetCategoryLook(draft, repoDefault, 'hair');
    expect(draft.wear.hair).toEqual(repoDefault.wear.hair);
    expect(draft.wear.shoes?.colors?.main).toBe('#000000');
    resetCategoryLook(draft, repoDefault, 'body');
    expect(draft.body).toEqual(repoDefault.body);
  });
});

describe('editor state: R3 save results', () => {
  it('handles a saved result: new baseline, clean, saved banner', () => {
    const state = editHairColor(start());
    const sent = send(state, { type: 'save-start' });
    expect(sent.saving).toBe(true);
    const savedLook = JSON.parse(JSON.stringify(sent.look)) as Look;
    savedLook.wear.hair = { id: 'short-crop', colors: { main: '#111111' } };
    const result = send(sent, { type: 'save-result', result: { ok: true, slug: 'matteo', look: savedLook, rev: 2 } });
    expect(result.saving).toBe(false);
    expect(result.dirty).toBe(false);
    expect(result.saved).toEqual(savedLook);
    expect(result.banner.kind).toBe('saved');
    expect(result.banner.tone).toBe('success');
  });

  it('handles a conflict with keep-mine and use-theirs', () => {
    const state = editHairColor(start());
    const theirs = stored();
    theirs.wear.hair = { id: 'swept-back-bun', colors: { main: '#335577' } };
    const conflicted = send(state, {
      type: 'save-result',
      result: {
        ok: false,
        kind: 'conflict',
        conflict: { rev: 3, look: theirs },
        message: 'Your look was changed somewhere else.'
      }
    });
    expect(conflicted.conflict?.rev).toBe(3);
    expect(conflicted.banner.kind).toBe('conflict');
    expect(conflicted.banner.actions).toEqual(['keep-mine', 'use-theirs']);
    expect(conflicted.dirty).toBe(true);

    const adopted = send(conflicted, { type: 'use-theirs', look: theirs });
    expect(adopted.conflict).toBeNull();
    expect(adopted.dirty).toBe(false);
    expect(adopted.look).toEqual(theirs);
    expect(adopted.saved).toEqual(theirs);
    expect(adopted.banner.kind).toBe('saved-override');
  });

  it('clears a conflict when keep-mine saves the draft', () => {
    const state = editHairColor(start());
    const conflicted = send(state, {
      type: 'save-result',
      result: {
        ok: false,
        kind: 'conflict',
        conflict: { rev: 3, look: stored() },
        message: 'Your look was changed somewhere else.'
      }
    });
    const kept = JSON.parse(JSON.stringify(conflicted.look)) as Look;
    const resolved = send(
      conflicted,
      { type: 'save-start' },
      { type: 'save-result', result: { ok: true, slug: 'matteo', look: kept, rev: 4 } }
    );
    expect(resolved.conflict).toBeNull();
    expect(resolved.saved).toEqual(kept);
    expect(resolved.dirty).toBe(false);
    expect(resolved.banner.kind).toBe('saved');
  });

  it('maps every failure kind to a user-facing banner', () => {
    const cases: Array<{ kind: 'invalid' | 'rate_limited' | 'offline' | 'signed_out' | 'no_me' | 'error'; expected: string }> = [
      { kind: 'invalid', expected: 'invalid' },
      { kind: 'rate_limited', expected: 'rate-limited' },
      { kind: 'offline', expected: 'offline' },
      { kind: 'signed_out', expected: 'signed-out' },
      { kind: 'no_me', expected: 'error' },
      { kind: 'error', expected: 'error' }
    ];
    for (const testCase of cases) {
      const state = start();
      const result = testCase.kind === 'invalid'
        ? send(state, {
            type: 'save-result',
            result: {
              ok: false,
              kind: 'invalid',
              errors: [{ path: 'wear.top', code: 'missing-required-slot', message: 'A top is required.' }],
              message: 'Invalid look.'
            }
          })
        : send(state, {
            type: 'save-result',
            result: { ok: false, kind: testCase.kind, message: `failure: ${testCase.kind}` }
          });
      expect(result.banner.kind, testCase.kind).toBe(testCase.expected);
      expect(result.banner.message.length).toBeGreaterThan(0);
      expect(result.saving).toBe(false);
    }
  });

  it('shows the stale repo-default banner with its two actions until a save lands', () => {
    const state = start({ stale: true });
    expect(state.banner.kind).toBe('repo-default-changed');
    expect(state.banner.actions).toEqual(['keep-mine', 'use-new-default']);
    const dismissed = send(state, { type: 'dismiss-banner' });
    expect(dismissed.banner.kind).toBe('repo-default-changed');

    const saved = stored();
    const result = send(state, {
      type: 'save-result',
      result: { ok: true, slug: 'matteo', look: saved, rev: 4 }
    });
    expect(result.stale).toBe(false);
    expect(result.banner.kind).toBe('saved');
  });

  it('handles a successful reset and its failure kinds', () => {
    const saved = stored();
    const state = start({ look: saved, saved });
    const reset = send(
      state,
      { type: 'reset-start' },
      { type: 'reset-result', result: { ok: true, slug: 'matteo', look: state.repoDefault } }
    );
    expect(reset.saved).toBeNull();
    expect(reset.look).toEqual(state.repoDefault);
    expect(reset.banner.kind).toBe('reset');
    expect(reset.dirty).toBe(false);

    const failed = send(state, {
      type: 'reset-result',
      result: { ok: false, kind: 'offline', message: 'You are offline.' }
    });
    expect(failed.banner.kind).toBe('offline');
    expect(failed.banner.tone).toBe('warning');
  });
});

describe('editor state: parts and categories', () => {
  it('toggles a part on and off, replacing what was in the slot', () => {
    const state = start();
    const tee = FIXTURE_INDEX.parts['tee-crew'];
    const draft = stored();
    delete draft.wear.top;
    delete draft.tattoos;
    expect(state.validation.ok).toBe(true);
    togglePart(draft, tee, FIXTURE_INDEX);
    expect(draft.wear.top).toEqual({ id: 'tee-crew' });
    expect(isPartWorn(draft, tee)).toBe(true);
    expect(wornSlot(draft, tee)).toBe('top');
    togglePart(draft, tee, FIXTURE_INDEX);
    expect(draft.wear.top).toBeUndefined();
  });

  it('takes off a one-piece that occupies the target slot', () => {
    const draft = stored();
    delete draft.wear.outer;
    delete draft.wear.shoes;
    delete draft.tattoos;
    const dress = FIXTURE_INDEX.parts['dress-short'];
    const tee = FIXTURE_INDEX.parts['tee-crew'];
    delete draft.wear.top;
    togglePart(draft, tee, FIXTURE_INDEX);
    draft.wear.bottom = { id: 'jeans-straight' };
    togglePart(draft, dress, FIXTURE_INDEX);
    expect(draft.wear.top).toBeUndefined();
    expect(draft.wear.bottom).toEqual({ id: 'dress-short' });
    togglePart(draft, tee, FIXTURE_INDEX);
    expect(draft.wear.bottom).toBeUndefined();
    expect(draft.wear.top).toEqual({ id: 'tee-crew' });
  });

  it('takes off a worn part that does not fit with the new one and says so (round 1212)', () => {
    const draft = stored();
    draft.wear.hair = { id: 'swept-back-bun' };
    const hat = FIXTURE_INDEX.parts['top-hat'];
    expect(conflictingWorn(draft, hat, FIXTURE_INDEX).map((part) => part.id)).toEqual(['swept-back-bun']);
    const dropped = togglePart(draft, hat, FIXTURE_INDEX);
    expect(dropped.map((part) => part.id)).toEqual(['swept-back-bun']);
    expect(draft.wear.hair).toBeUndefined();
    expect(draft.wear.hat).toEqual({ id: 'top-hat' });
    const notice = swapNotice(hat, dropped);
    expect(notice?.kind).toBe('swapped');
    expect(notice?.message).toContain('Top hat');
    expect(notice?.message).toContain('Swept back with bun');
    expect(swapNotice(hat, [])).toBeNull();
  });

  it('shows the swap notice in the banner and undo brings the part back', () => {
    const state = start();
    const base = send(state, {
      type: 'edit',
      update: (draft) => {
        draft.wear.hair = { id: 'swept-back-bun' };
      }
    });
    const hat = FIXTURE_INDEX.parts['top-hat'];
    let dropped: ReturnType<typeof togglePart> = [];
    const next = send(base, {
      type: 'edit',
      update: (draft) => {
        dropped = togglePart(draft, hat, FIXTURE_INDEX);
      },
      notice: () => swapNotice(hat, dropped)
    });
    expect(next.look.wear.hair).toBeUndefined();
    expect(next.banner.kind).toBe('swapped');
    const undone = send(next, { type: 'undo' });
    expect(undone.look.wear.hair).toEqual({ id: 'swept-back-bun' });
    expect(undone.look.wear.hat).toBeUndefined();
  });

  it('picking a hair that does not fit with the worn hat takes the hat off', () => {
    const draft = stored();
    draft.wear.hat = { id: 'top-hat' };
    const bun = FIXTURE_INDEX.parts['swept-back-bun'];
    const dropped = togglePart(draft, bun, FIXTURE_INDEX);
    expect(dropped.map((part) => part.id)).toEqual(['top-hat']);
    expect(draft.wear.hat).toBeUndefined();
    expect(draft.wear.hair).toEqual({ id: 'swept-back-bun' });
    expect(swapNotice(bun, dropped)?.message).toBe(
      'Swept back with bun does not fit with Top hat, so Top hat came off. Undo to bring it back.'
    );
  });

  it('a part that fits drops nothing and shows no swap banner', () => {
    const draft = stored();
    draft.wear.hat = { id: 'top-hat' };
    const crop = FIXTURE_INDEX.parts['short-crop'];
    expect(togglePart(draft, crop, FIXTURE_INDEX)).toEqual([]);
    expect(draft.wear.hat).toEqual({ id: 'top-hat' });
  });

  it('the swap banner is an info banner that the next edit, undo, redo and dismiss clear; redo repeats the swap', () => {
    const hat = FIXTURE_INDEX.parts['top-hat'];
    const base = send(start(), {
      type: 'edit',
      update: (draft) => {
        draft.wear.hair = { id: 'swept-back-bun' };
      }
    });
    let dropped: ReturnType<typeof togglePart> = [];
    const swapped = send(base, {
      type: 'edit',
      update: (draft) => {
        dropped = togglePart(draft, hat, FIXTURE_INDEX);
      },
      notice: () => swapNotice(hat, dropped)
    });
    expect(swapped.banner).toMatchObject({ kind: 'swapped', tone: 'info' });
    expect(swapped.banner.message).not.toContain('\u2014');
    expect(swapped.validation.ok).toBe(true);
    expect(send(swapped, { type: 'dismiss-banner' }).banner.kind).not.toBe('swapped');
    expect(editHairColor(swapped).banner.kind).not.toBe('swapped');
    const undone = send(swapped, { type: 'undo' });
    expect(undone.banner.kind).not.toBe('swapped');
    expect(undone.look.wear.hair).toEqual({ id: 'swept-back-bun' });
    expect(undone.look.wear.hat).toBeUndefined();
    const redone = send(undone, { type: 'redo' });
    expect(redone.look.wear.hair).toBeUndefined();
    expect(redone.look.wear.hat).toEqual({ id: 'top-hat' });
  });

  it('a category reset takes off a worn part that does not fit with the restored default', () => {
    const repoDefault = stored();
    repoDefault.wear.hair = { id: 'swept-back-bun' };
    const state = send(start({ repoDefault, look: repoDefault }), {
      type: 'edit',
      update: (draft) => {
        draft.wear.hair = { id: 'short-crop' };
        draft.wear.hat = { id: 'top-hat' };
      }
    });
    expect(state.validation.ok).toBe(true);
    const reset = send(state, { type: 'reset-category', category: 'hair' });
    expect(reset.look.wear.hair).toEqual({ id: 'swept-back-bun' });
    expect(reset.look.wear.hat).toBeUndefined();
    expect(reset.validation.ok).toBe(true);
    expect(reset.banner.kind).toBe('swapped');
    expect(send(reset, { type: 'undo' }).look.wear.hat).toEqual({ id: 'top-hat' });
    const draft = stored();
    expect(dropConflictsAfterReset(draft, 'body', FIXTURE_INDEX).dropped).toEqual([]);
  });

  it('opening a saved look that already wears a blocked pair keeps both parts and reports the conflict', () => {
    const saved = stored();
    saved.wear.hair = { id: 'swept-back-bun' };
    saved.wear.hat = { id: 'top-hat' };
    const state = start({ look: saved, saved });
    expect(state.look.wear.hair).toEqual({ id: 'swept-back-bun' });
    expect(state.look.wear.hat).toEqual({ id: 'top-hat' });
    expect(state.validation.ok).toBe(false);
    expect(state.banner.kind).not.toBe('swapped');
  });

  it('toggles tattoos and changes options on a worn part', () => {
    const draft = stored();
    delete draft.tattoos;
    const tattoo = FIXTURE_INDEX.parts['forearm-ink'];
    togglePart(draft, tattoo, FIXTURE_INDEX);
    expect(draft.tattoos).toEqual([{ id: 'forearm-ink', color: DEFAULT_TATTOO_COLOR }]);
    togglePart(draft, tattoo, FIXTURE_INDEX);
    expect(draft.tattoos).toBeUndefined();

    const beard = FIXTURE_INDEX.parts['short-full'];
    draft.wear.beard = { id: 'short-full', options: { length: 'short' } };
    setPartOption(draft, beard, 'length', 'long');
    expect(draft.wear.beard?.options).toEqual({ length: 'long' });
  });

  it('lists only live parts of a category, by name', () => {
    const outer = partsForCategory(FIXTURE_INDEX, 'outerwear').map((part) => part.id);
    expect(outer).toEqual(['track-jacket']);
    expect(partsForCategory(FIXTURE_INDEX, 'body')).toEqual([]);
    expect(partsForCategory(FIXTURE_INDEX, 'jewellery').map((part) => part.id)).toContain('stud');
  });
});

describe('editor state: copy as repo file', () => {
  it('writes schema order, 2-space JSON and a trailing newline', () => {
    const look = stored();
    const text = repoLookJson(look);
    expect(text.endsWith('\n')).toBe(true);
    expect(text.startsWith('{\n  "$schema": "../schema/character-1.schema.json",\n  "version": 1,')).toBe(true);
    expect(text).toContain('\n  "body": {\n    "height": 1.75,');
    const parsed = JSON.parse(text) as Look;
    expect(parsed.$schema).toBe('../schema/character-1.schema.json');
    expect(normalizeLook(parsed)).toEqual(normalizeLook(look));
    expect(repoLookFileName(look)).toBe('matteo.json');
  });

  it('keeps wear slots in FORMAT order, not insertion order', () => {
    const look = stored();
    look.wear = {
      shoes: { id: 'sneakers-low' },
      top: { id: 'tee-crew' },
      bottom: { id: 'jeans-straight' },
      hair: { id: 'short-crop' }
    };
    const text = repoLookJson(look);
    expect(text.indexOf('"hair"')).toBeLessThan(text.indexOf('"top"'));
    expect(text.indexOf('"top"')).toBeLessThan(text.indexOf('"bottom"'));
    expect(text.indexOf('"bottom"')).toBeLessThan(text.indexOf('"shoes"'));
  });
});
