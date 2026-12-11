/**
 * Seam between the shared room code and the diorama-only toon module.
 *
 * toon.ts (ramp, rim light, light rig) is large and only the diorama theme
 * needs it, so index.ts imports it dynamically and the module registers its
 * two hooks here when it loads. The habbo path never loads it and never pays
 * for it in the main chunk.
 */

import type { Material } from 'three';

export interface ToonHooks {
  toToonMaterial(source: Material): Material;
  restoreMaterialHooks(material: Material): void;
}

let hooks: ToonHooks | null = null;

export function registerToonHooks(next: ToonHooks): void {
  hooks = next;
}

export function toonLoaded(): boolean {
  return hooks !== null;
}

/** Convert a glTF person material to toon. Needs toon.ts to be loaded. */
export function toonMaterial(source: Material): Material {
  if (!hooks) {
    throw new Error('toon module not loaded: import("./toon") before lit materials');
  }
  return hooks.toToonMaterial(source);
}

/** Re-apply per-instance hooks on a cloned material; a no-op without toon. */
export function restoreToonHooks(material: Material): void {
  hooks?.restoreMaterialHooks(material);
}
