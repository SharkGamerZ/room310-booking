# Character editor in the app (task E4)

How the editor, the admin section and the room's looks are wired. The editor sits behind one flag that is
on for everybody (T20), with a per-browser opt-out.

## The flag

`SHOW_CHARACTER_EDITOR` in `src/lib/features.ts`. T20: **on for everybody**. Per browser opt-out:

- `?editor=0` turns it off in this browser (remembered in `localStorage` key `room310.characterEditor` = `0`).
- `?editor=1` turns it on again (forgets the opt-out).
- With no storage it is on; `?editor=0` still holds for that page load.
- The habbo room shows saved looks whatever the flag says (T20), so people drawn from looks never depend on it.

With the flag on (the default):

| Where | What |
|---|---|
| Account menu | "Edit my character" (`characterMenuItems` in `src/lib/characters/editor-open.ts`) |
| You tab | a "Your character" card with the same button (`CharacterEntryCard.svelte`) |
| Sign-in "Add character" | after the new person enters, the editor opens first (`openEditorAfterJoin`) |
| Admin page | section "Character looks": list, Edit, History and Restore, Reset (`AdminCharacters.svelte`) |
| Habbo room | people are assembled from parts through the looks store (`roomLooksOptions`); there is no other 3D theme any more (the diorama is archived) |

## Files

- `src/components/character/CharacterEditorHost.svelte`: tiny, always loaded by `Main.svelte`; opens the editor.
- `src/components/character/CharacterEditorMount.svelte`: lazy; loads the parts index, the repo defaults and
  `looks.loadMe()`, wires the E1 editor to the store, fills the `preview` (E2 preview) and `colorPicker`
  (`CharacterColors.svelte`) snippets. With an `admin` prop it edits anybody's look through the admin endpoints.
- `src/lib/characters/editor-open.ts`, `room-looks.ts`, `starter-look.ts`: small helpers (see their headers).
- `scripts/characters/e2e-editor.mjs`: the end-to-end check, see below.

## Live updates

`GET /api/week` carries `looksRev` (highest `character_look_history` id, 0 when the table is missing). Every
save and reset also writes an event, so the live poll refetches the week; `RoomView.svelte` hands the payload
to `noteWeekLooks`, which calls `looks.noteLooksRev`. The store refetches `/api/looks` (ETag, 304) only when the
number moved, and the avatar layer rebuilds only the people whose look hash changed.

## People without a repo default (new characters)

`startingLook` (`starter-look.ts`) gives the editor its base: the repo default of the slug, else the repo default
`default-new`, else a plain look built from the index (crew cut, plain tee, plain trousers, low sneakers).
In the room such a person is drawn as `guest` until their first save, exactly as before.

Since round 1211b W8 stage 2 (2026-12-11) the guest *is* the default character: a 1994 Berlusconi caricature
(navy double-breasted `suit-double` with a plain lapel pin, white shirt, blue tie, pocket square, tan, grin,
`slick-back` hair). `characters/default-new.json` carries the same body, face, wear, tattoos and mug as
`characters/room310/guest.json` (only id, name and the guest's `screen` differ); `tests/new-character.test.ts`
fails when the two drift apart, so change both files together.

### The suit look (T20)

`characters/default-new.json` is in `public/room3d/habbo/characters.json` under the slug `default-new`, so
`startingLook` returns it for every person without a repo default. New people are also *given* it as their saved look
when they join (see `docs/characters/fighter-default-look.md`).

## Worker

- `worker/looks-data.ts` now imports the real `public/room3d/habbo/parts/index.slim.json` and
  `public/room3d/habbo/characters.json` (it was an empty stub, so every save was rejected as "unknown part").
  `worker/looks-data.test.ts` checks that every repo default validates against that index.
- Migration `0004_character_looks.sql` must be applied to the remote D1 before the looks API works there.
  `/api/week` survives without it (`looksRev` is 0).

## End-to-end check

```
npx vite build
node scripts/characters/e2e-editor.mjs
```

One process: local D1 migrations, `wrangler dev`, headless browser. Sign in, edit, save, reload, a second
context sees the look live, admin edit and reset, "Add character", and the flag-off case. Screenshots go to
`out/e2e-editor/` (gitignored, or the folder in `E2E_OUT`). Some sandboxed browsers report
`navigator.onLine === false`, so the script pins it to true.
