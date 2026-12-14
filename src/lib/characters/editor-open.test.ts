import { get } from 'svelte/store';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as editorOpen from './editor-open';
import { characterEditorOpen, characterMenuItems, openCharacterEditor } from './editor-open';
import { noteWeekLooks } from './room-looks';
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

  it('a new person does not land in the editor after joining (no auto-open)', () => {
    expect('openEditorAfterJoin' in editorOpen).toBe(false);
    expect('takeOpenAfterJoin' in editorOpen).toBe(false);
    const select = readFileSync('src/components/fighter/FighterSelect.svelte', 'utf8');
    expect(select).not.toContain('openEditorAfterJoin');
    const host = readFileSync('src/components/character/CharacterEditorHost.svelte', 'utf8');
    expect(host).not.toContain('takeOpenAfterJoin');
  });

  it('the week looksRev is harmless', () => {
    expect(() => noteWeekLooks({ looksRev: 3 })).not.toThrow();
    expect(() => noteWeekLooks(null)).not.toThrow();
  });
});
