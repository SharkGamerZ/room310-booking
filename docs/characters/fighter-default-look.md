# Default look of a new character (Add character)

Owner decision 2026-12-10: a character made with "Add character" on the sign-in screen starts as a
cartoon Silvio Berlusconi: dark suit, white shirt, tie, swept-back dark hair with a receding
hairline, big smile.

Round 1211b W8 stage 2 (2026-12-11): the look is now the guest look as well, a 1994 "discesa in campo" version:
navy double-breasted jacket (`suit-double`, option `pin: round`, a plain blue and white lapel pin), white shirt,
blue tie, white pocket square, strong tan, grin, dark brown `slick-back` hair with a full hairline. `default-new.json`
mirrors `characters/room310/guest.json` (see app-integration.md). The part list below is the T20 one.

## Status: done (T20, 2026-12-10)

The parts exist and the switch-over is made:

- `characters/default-new.json` is the look of a new person (copy of `archive/characters-wip/fighter-default.json`, with
  the jacket; the working files were archived on 2026-12-11). `scripts/characters/pack.mjs` carries it in `public/room3d/habbo/characters.json` under the slug
  `default-new`. It is not a roster member (`rosterFromLooks` skips it), and its parts load as single files, so the
  roster pack stays under its budget.
- `POST /api/join` with `create: true` saves that look as the person's own saved look (`character_looks` rev 1, one
  history row, `updated_by = system:new-character`, `newCharacterLookStatements` in `worker/looks.ts`). A roster name
  keeps the repo default of its slug and gets no row. `people.default_look` is no longer set.
- Backfill for people made before: `backfillNewCharacterLooks` (`worker/looks.ts`) writes the same row for everybody
  with `default_look = 'berlusconi'` and no look row. It runs on the first `GET /api/looks` or `GET /api/me/look` of
  each Worker isolate, is idempotent, never touches an existing look and leaves the marker column alone (a rollback
  still finds it). No remote migration is needed for it.
- The client no longer reads the marker: `figureFor` (`src/lib/fighter/keys.ts`) gives a roster name its look and
  anybody else the new-character look; the stage assembles both from `characters.json`. The old box figure is
  archived as `archive/silvio.ts`. `public/fighters/silvio.png` is rendered from the real look
  (`node scripts/fighter/portraits.mjs silvio`).
- The column `people.default_look` stays (harmless, `GET /api/characters` still carries it, nothing reads it).

What follows is the original plan, kept for the part list.

## Parts the character thread must add

Colours are the ones of the fallback figure. Ids are suggestions in the spec's naming style.

| Slot / field   | Part or style (new)        | Needed variation                                                   |
|----------------|----------------------------|--------------------------------------------------------------------|
| `hair`         | `swept-back-receding`      | slick back, bare forehead, two temple tufts, option `hairline`; channel `main` `#1d1612` |
| `top`          | `shirt-dress` (collar)     | white `#f1eee6`, seated mode `show`                                |
| `outer`        | `suit-jacket`              | two-button, lapels, V open to shirt and tie; channels `main` `#27324a`, `lapel` `#3a4866`; seated mode `show` |
| `neck-a`       | `tie-classic`              | long tie plus knot; channels `main` `#2d5fa8`, `knot` `#254f8d`     |
| `chest`        | `pocket-square`            | white `#f4f1ea`, goes with the jacket                              |
| `bottom`       | `trousers-suit`            | straight dress trousers, same fabric as the jacket `#27324a`       |
| `shoes`        | `shoes-dress`              | black `#14110f`, low sole                                          |
| `waist`        | `belt-thin` (optional)     | black `#0f0d0c`                                                    |
| `face.mouth`   | style `grin` (new value)   | wide smile with a white teeth row and dark corners; today only `smile`, `full`, `flat` |
| `face.brows`   | `thick` exists             | colour `#1d1612`                                                   |
| `face.extras`  | `blush` exists             | warm cheeks `#e08a6a`                                              |
| `body.skin`    | no part                    | tanned `#d99a6c`                                                   |
| `body.height`  | no part                    | 1.65 m, build `average`, head `standard`                           |

Everything else in the list (eyes `round` `#1a1512`, nose `small`) exists in the vocabulary
(`src/lib/characters/types.ts`). So the missing pieces are seven wear parts (`swept-back-receding`,
`shirt-dress`, `suit-jacket`, `tie-classic`, `pocket-square`, `trousers-suit`, `shoes-dress`, plus the
optional `belt-thin`) and one face value (`mouth: grin`).

## The look, once the parts exist

```json
{
  "version": 1,
  "id": "default-new",
  "name": "New character",
  "body": { "height": 1.65, "build": "average", "legs": "short", "head": "standard", "skin": "#d99a6c" },
  "face": {
    "eyes": { "style": "round", "color": "#1a1512" },
    "brows": { "style": "thick", "color": "#1d1612" },
    "mouth": { "style": "grin", "color": "#6e2a22" },
    "nose": "small",
    "extras": ["blush"]
  },
  "wear": {
    "hair": { "id": "swept-back-receding", "colors": { "main": "#1d1612" } },
    "top": { "id": "shirt-dress", "colors": { "main": "#f1eee6" } },
    "outer": { "id": "suit-jacket", "colors": { "main": "#27324a", "lapel": "#3a4866" } },
    "neck-a": { "id": "tie-classic", "colors": { "main": "#2d5fa8", "knot": "#254f8d" } },
    "chest": { "id": "pocket-square", "colors": { "main": "#f4f1ea" } },
    "bottom": { "id": "trousers-suit", "colors": { "main": "#27324a" } },
    "shoes": { "id": "shoes-dress", "colors": { "main": "#14110f" } }
  },
  "tattoos": [],
  "mug": { "color": "#d9b13b" }
}
```

## Switch-over, when the parts exist

1. Add the look as `characters/default-new.json` (the repo default for new people).
2. In `POST /api/join` with `create: true`, write it as the person's saved look (the `character_looks`
   upsert of `worker/looks.ts`, slug from `slugForPerson`) instead of setting `default_look`.
3. Backfill: for every person with `default_look = 'berlusconi'` and no `character_looks` row, write the
   same row, then stop reading the marker (`figureFor` in `src/lib/fighter/keys.ts`) and delete
   `src/lib/fighter/silvio.ts`. The column can stay (harmless) or be dropped in a later migration.
4. Re-render `public/fighters/silvio.png` from the real look, or draw every tile from the look.
