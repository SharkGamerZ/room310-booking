import { get } from 'svelte/store';
import { describe, expect, it } from 'vitest';
import { characterEditorOpen, characterMenuItems, openCharacterEditor, openEditorAfterJoin, takeOpenAfterJoin } from './editor-open';
import { noteWeekLooks, roomLooksOptions } from './room-looks';
import { SHOW_CHARACTER_EDITOR } from '../features';

/** Tests run without a window, so SHOW_CHARACTER_EDITOR is false here (the flag itself is tested in features.test.ts): everything must stay inert. */
describe('character editor entry points without a browser', () => {
  it('the flag is off without a window', () => {
    expect(SHOW_CHARACTER_EDITOR).toBe(false);
  });

  it('adds no menu item and does not open', () => {
    expect(characterMenuItems).toEqual([]);
    openCharacterEditor();
    expect(get(characterEditorOpen)).toBe(false);
  });

  it('"Add character" leaves nothing behind for the editor', () => {
    openEditorAfterJoin();
    expect(takeOpenAfterJoin()).toBe(false);
  });

  it('the diorama gets no extra mount options and the week looksRev is harmless', async () => {
    // T20: the habbo room always draws saved looks (no editor flag involved); the diorama keeps baked people.
    expect(await roomLooksOptions('diorama')).toEqual({});
    expect(() => noteWeekLooks({ looksRev: 3 })).not.toThrow();
    expect(() => noteWeekLooks(null)).not.toThrow();
  });
});
