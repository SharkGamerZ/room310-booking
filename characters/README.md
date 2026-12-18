# Characters

One JSON file per person: `characters/<set>/<slug>.json`. The file picks parts and colours; the app assembles the
3D person from them. Start from [_template.json](_template.json), or see
[CONTRIBUTING-characters.md](../CONTRIBUTING-characters.md) once it exists.

This page is generated from [schema/character-1.schema.json](schema/character-1.schema.json) by
`node scripts/characters/gen-readme.mjs`. Do not edit it by hand.

## Rules

- JSON, 2-space indent, keys in the order below. Start the file with
  `"$schema": "../schema/character-1.schema.json"` so your editor autocompletes and underlines mistakes. The template sits
  one folder higher, so it says `./schema/...`: change it to `../schema/...` when you copy it into a set folder.
- Strict: an unknown key is an error. Colours are lowercase `#rrggbb`. Ids are lowercase letters, digits and hyphens.
- One item per slot, so conflicts cannot be written. A one-piece (a dress) fills more than one slot.
- `top` and `bottom` are required, directly or through a one-piece. Empty `shoes` means bare feet.
- Part ids, colour channel names and option values are checked against the part index, not by the schema. The
  validator tells you which ids exist.
- Hard caps: 4096 bytes, at most 24 worn items (tattoos included), 3600 triangles (the shipped roster stays at or
  below 2900).
- Only `id` is required inside a worn item. Missing colour channels use the part defaults.

## Field reference

| Field | Type or allowed values | Required | Meaning |
|---|---|---|---|
| `$schema` | string | no | Path to this schema, repo files only (dropped when saved in the app). |
| `version` | `1` | yes | Format version. This schema is version 1. |
| `id` | id (lowercase, digits, hyphens) | yes | Roster key, equal to the file name without .json. |
| `name` | string | yes | Display name on the name chip. |
| `aliases` | list of string (max 8) | no | Other names that map to this character (Franci for francesco). |
| `github` | string | no | GitHub username, repo files only (code owner for pull requests). |
| `consent` | boolean | no | Repo files only. true when the person named in the file agreed to publish their name and look. Required in characters/room310/. |
| `body` | object | yes | Size and shape. |
| `body.height` | number 1.4 to 2.1 | yes | Metres, at most two decimals (1.40 to 2.10). |
| `body.build` | `slim` \| `average` \| `broad` \| `curvy` | yes | Body build. |
| `body.legs` | `short` \| `average` \| `long` | yes | Leg length. |
| `body.head` | `standard` \| `soft` \| `square` | yes | Head and jaw shape. |
| `body.skin` | colour `#rrggbb` | yes | Skin colour. |
| `face` | object | yes | The painted face. |
| `face.eyes` | object | yes | Eyes: style and iris colour. |
| `face.eyes.style` | `round` \| `narrow` \| `wide` | yes | Style. |
| `face.eyes.color` | colour `#rrggbb` | yes | Colour. |
| `face.brows` | object | yes | Eyebrows: style and colour. |
| `face.brows.style` | `straight` \| `thin` \| `thick` \| `none` | yes | Style. |
| `face.brows.color` | colour `#rrggbb` | yes | Colour. |
| `face.mouth` | object | yes | Mouth: style and lip colour. |
| `face.mouth.style` | `smile` \| `full` \| `flat` \| `grin` \| `none` | yes | Style. |
| `face.mouth.color` | colour `#rrggbb` | yes | Colour. |
| `face.nose` | `none` \| `small` \| `wide` | yes | Nose. |
| `face.extras` | list of `blush` \| `freckles` \| `lashes` \| `lashes-long` \| `beauty-mark` | no | Small face details. |
| `wear` | object | yes | Slot name to the worn part. One item per slot. |
| `wear.hair` | worn item | no | Hairstyle (one item). |
| `wear.beard` | worn item | no | Beard. |
| `wear.moustache` | worn item | no | Moustache. |
| `wear.hat` | worn item | no | Hat or cap. |
| `wear.headband` | worn item | no | Headband or bandana. |
| `wear.eyewear` | worn item | no | Glasses. |
| `wear.ear-l` | worn item | no | Left ear: earring. |
| `wear.ear-r` | worn item | no | Right ear: earring. |
| `wear.nose` | worn item | no | Nose piercing. |
| `wear.brow-piercing` | worn item | no | Eyebrow piercing. |
| `wear.lip-piercing` | worn item | no | Lip piercing. |
| `wear.neck-a` | worn item | no | Scarf, tie or bow tie. |
| `wear.neck-b` | worn item | no | Necklace, chain, pendant or lanyard. |
| `wear.top` | worn item | see rules | T-shirt, shirt, polo, sweater, hoodie. Required (or a one-piece that fills it). |
| `wear.outer` | worn item | no | Jacket or coat worn over the top. |
| `wear.bottom` | worn item | see rules | Trousers, jeans, skirt, shorts. Required (or a one-piece that fills it). |
| `wear.shoes` | worn item | no | Shoes. Empty means bare feet. |
| `wear.wrist-l` | worn item | no | Left wrist: watch or bracelet. |
| `wear.wrist-r` | worn item | no | Right wrist: watch or bracelet. |
| `wear.back` | worn item | no | Bag or backpack. |
| `wear.waist` | worn item | no | Belt. |
| `wear.chest` | worn item | no | Pin or badge. |
| `wear.<slot>.id` | id (lowercase, digits, hyphens) | yes | Part id from the part index. |
| `wear.<slot>.colors` | object | no | Colour channel name to colour. Channels are declared by the part. |
| `wear.<slot>.options` | object | no | Option name to one of the values the part declares (for example beard length). |
| `wear.<slot>.pattern` | object | no | Cloth pattern, only on parts that list patterns. |
| `wear.<slot>.pattern.id` | `plain` \| `stripes-h` \| `stripes-v` \| `plaid` \| `check` \| `dots` \| `colourblock` | yes | Pattern id. |
| `wear.<slot>.pattern.colors` | object | no | The two pattern colours. |
| `wear.<slot>.pattern.colors.a` | colour `#rrggbb` | no | Lowercase colour, like #3a5a45. |
| `wear.<slot>.pattern.colors.b` | colour `#rrggbb` | no | Lowercase colour, like #3a5a45. |
| `tattoos` | list of object (max 4) | no | Tattoos painted on the skin. |
| `tattoos[].id` | id (lowercase, digits, hyphens) | yes | Tattoo id from the part index. |
| `tattoos[].side` | `left` \| `right` | no | Which arm. |
| `tattoos[].color` | colour `#rrggbb` | yes | Ink colour. |
| `mug` | object | no | The mug held in the mug pose. |
| `mug.color` | colour `#rrggbb` | yes | Mug colour. |
| `screen` | `code` \| `terminal` \| `slides` \| `paper` \| `plot` \| `browser` | no | What the person's monitor shows. |
