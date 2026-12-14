/**
 * Entry points of the character editor for the app shell (task E4). Kept tiny on purpose: Main.svelte
 * imports this file, everything heavy (the editor, the 3D preview, the colour picker) loads from
 * CharacterEditorMount.svelte only after the editor is opened.
 *
 * All of it is a no-op while the SHOW_CHARACTER_EDITOR flag is off (src/lib/features.ts).
 */

import { writable } from 'svelte/store';
import { SHOW_CHARACTER_EDITOR } from '../features';

/** True while "Edit my character" is open. CharacterEditorHost.svelte renders it. */
export const characterEditorOpen = writable(false);

export function openCharacterEditor(): void {
  if (SHOW_CHARACTER_EDITOR) characterEditorOpen.set(true);
}

/** Account menu items (the AccountMenu `items` shape); empty while the flag is off. */
export const characterMenuItems: Array<{ label: string; run: () => void }> = SHOW_CHARACTER_EDITOR
  ? [{ label: 'Edit my character', run: openCharacterEditor }]
  : [];
