import type { Palette, PaletteSwatch } from './palettes';

/**
 * Curated colour swatches for the character editor (task E2). The shape lives
 * in palettes.ts (task T1); this file only holds data, so the picker, the
 * randomizer and the tests share one source and the swatches can be reviewed
 * in one place.
 *
 * Hair, skin and clothes are deliberately small sets: the editor is not a
 * colour wheel, it offers combinations that were looked at. Free hex entry is
 * still allowed in the picker for anything the curated sets do not cover.
 */

function swatch(hex: string, name: string): PaletteSwatch {
  return { hex, name };
}

/** Near-black, five browns, two blonds, two greys: the hair in the room today. */
export const HAIR_NATURAL: Palette = {
  id: 'hair-natural',
  label: 'Natural hair',
  families: ['hair'],
  swatches: [
    swatch('#1b1512', 'Near black'),
    swatch('#221c1e', 'Soft black'),
    swatch('#2c2326', 'Ink black'),
    swatch('#3a2a23', 'Dark brown'),
    swatch('#4d3427', 'Chestnut'),
    swatch('#5c4030', 'Walnut'),
    swatch('#6b4e33', 'Cocoa'),
    swatch('#7c5638', 'Auburn brown'),
    swatch('#8e684e', 'Caramel'),
    swatch('#a9855b', 'Honey blond'),
    swatch('#c8a26a', 'Sand blond'),
    swatch('#d8c39b', 'Light blond'),
    swatch('#87847f', 'Ash grey'),
    swatch('#b9b6ae', 'Silver grey')
  ]
};

/** Dyed hair: the hues the palette already uses, plus a few louder ones. */
export const HAIR_DYED: Palette = {
  id: 'hair-dyed',
  label: 'Dyed hair',
  families: ['hair'],
  swatches: [
    swatch('#822433', 'Wine red'),
    swatch('#b5483a', 'Brick red'),
    swatch('#d94f3d', 'Coral'),
    swatch('#c9702f', 'Copper'),
    swatch('#d9b13b', 'Gold'),
    swatch('#6f8f5a', 'Moss'),
    swatch('#3f7a5c', 'Emerald'),
    swatch('#3d7a8a', 'Teal'),
    swatch('#3a5578', 'Denim blue'),
    swatch('#2f5d8a', 'Royal blue'),
    swatch('#5b4a8a', 'Violet'),
    swatch('#8a4f7a', 'Plum'),
    swatch('#d77fa1', 'Rose pink'),
    swatch('#e8e6de', 'Platinum')
  ]
};

/**
 * Twelve skin tones: the six T5 tones (`#f6d2b4`, `#e8b592`, `#dda882`,
 * `#c08a63`, `#9a5f45`, `#4a2f22`, the set paint.test.ts paints), the legacy
 * Pontarelli tan `#d09e73`, and five in-betweens so the picker can step
 * smoothly from porcelain to deep.
 */
export const SKIN: Palette = {
  id: 'skin',
  label: 'Skin',
  families: ['skin'],
  swatches: [
    swatch('#f6d2b4', 'Porcelain'),
    swatch('#efc3a1', 'Peach'),
    swatch('#e8b592', 'Sand'),
    swatch('#dda882', 'Honey'),
    swatch('#d09e73', 'Warm tan'),
    swatch('#c08a63', 'Copper'),
    swatch('#b28060', 'Clay'),
    swatch('#9a5f45', 'Umber'),
    swatch('#87533d', 'Chestnut'),
    swatch('#6f4434', 'Walnut'),
    swatch('#5a362a', 'Espresso'),
    swatch('#4a2f22', 'Deep')
  ]
};

/** Iris colours that stay readable next to every skin tone. */
export const EYES: Palette = {
  id: 'eyes',
  label: 'Eyes',
  families: [],
  swatches: [
    swatch('#211814', 'Near black'),
    swatch('#2c201b', 'Dark brown'),
    swatch('#3b2a20', 'Brown'),
    swatch('#5a4028', 'Chestnut'),
    swatch('#6e5a2f', 'Hazel'),
    swatch('#8a5a2b', 'Amber'),
    swatch('#4e6b3a', 'Green'),
    swatch('#2f6b68', 'Teal'),
    swatch('#3f6480', 'Steel blue'),
    swatch('#2f5d8a', 'Blue'),
    swatch('#5a6670', 'Grey'),
    swatch('#7e98a8', 'Ice blue')
  ]
};

/** Lip and mouth colours, from natural rose to dark brick. */
export const LIPS: Palette = {
  id: 'lips',
  label: 'Mouth',
  families: [],
  swatches: [
    swatch('#d99893', 'Pale rose'),
    swatch('#c06e6c', 'Rose'),
    swatch('#b5585a', 'Raspberry'),
    swatch('#a85a4e', 'Terracotta'),
    swatch('#9a4b3c', 'Brick'),
    swatch('#8f4a3a', 'Copper red'),
    swatch('#8a5444', 'Warm brown'),
    swatch('#7c4d39', 'Cocoa'),
    swatch('#6e3a2e', 'Dark red'),
    swatch('#5a2e2a', 'Plum brown')
  ]
};

/** Clothing colours: neutrals plus the hues already used in the room. */
export const CLOTHING: Palette = {
  id: 'clothing',
  label: 'Clothing',
  families: ['cloth'],
  swatches: [
    swatch('#f4f2ea', 'Chalk'),
    swatch('#e9e6dc', 'Cream'),
    swatch('#d8c8a8', 'Sand'),
    swatch('#c9b18c', 'Beige'),
    swatch('#a98d5f', 'Khaki'),
    swatch('#d9b13b', 'Ochre'),
    swatch('#d94f3d', 'Coral'),
    swatch('#b5483a', 'Brick'),
    swatch('#822433', 'Wine'),
    swatch('#d77fa1', 'Pink'),
    swatch('#5b4a8a', 'Violet'),
    swatch('#1f3556', 'Navy'),
    swatch('#3a5578', 'Denim'),
    swatch('#6f8fb5', 'Faded blue'),
    swatch('#a9c6dc', 'Sky'),
    swatch('#2f6b68', 'Teal'),
    swatch('#3f5f46', 'Green'),
    swatch('#6f8f5a', 'Moss'),
    swatch('#294c37', 'Forest'),
    swatch('#8e8f91', 'Grey'),
    swatch('#33353a', 'Charcoal'),
    swatch('#1d1e21', 'Black'),
    swatch('#6b4b34', 'Leather'),
    swatch('#a9744f', 'Tan'),
    swatch('#c9702f', 'Rust')
  ]
};

/** Metals for glasses, jewellery and buckles. */
export const METALS: Palette = {
  id: 'metals',
  label: 'Metal',
  families: ['frame'],
  swatches: [
    swatch('#e6c65a', 'Gold'),
    swatch('#c9a24a', 'Brass'),
    swatch('#b8734a', 'Copper'),
    swatch('#d79a8a', 'Rose gold'),
    swatch('#d9d9d2', 'Silver'),
    swatch('#9aa3a9', 'Steel'),
    swatch('#4a5055', 'Gunmetal'),
    swatch('#1d1e21', 'Black metal')
  ]
};

export const PALETTES: readonly Palette[] = [
  HAIR_NATURAL,
  HAIR_DYED,
  SKIN,
  EYES,
  LIPS,
  CLOTHING,
  METALS
];

/** What the picker is colouring; maps to the palette set that fits it. */
export type PaletteTarget = 'hair' | 'skin' | 'eyes' | 'brows' | 'mouth' | 'clothing' | 'metals';

export function palettesFor(target: PaletteTarget): readonly Palette[] {
  switch (target) {
    case 'hair':
      return [HAIR_NATURAL, HAIR_DYED];
    case 'skin':
      return [SKIN];
    case 'eyes':
      return [EYES];
    case 'brows':
      return [HAIR_NATURAL];
    case 'mouth':
      return [LIPS];
    case 'clothing':
      return [CLOTHING];
    case 'metals':
      return [METALS];
  }
}
