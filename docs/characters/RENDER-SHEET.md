# One-command sheet renderer (task T4b)

Turn a character file into a PNG sheet you can look at before a pull request. No wrangler, no second terminal, no
Blender: it needs `npm install`, the built parts that are in the repo, and a Chrome-family browser.

## The command

    node scripts/characters/render-sheet.mjs <slug | path/to/file.json>

- A slug is looked up as `characters/<set>/<slug>.json`. A path can be anywhere on the machine.
- Output: `out/characters/<id>.png` (`<id>` is the `id` inside the file). `out/` is not committed.
- `npm run character -- <slug>` will call exactly this (script name reserved for task C1).
- The browser is found by itself: `CHROME_BIN`, then Thorium, Chromium, Chrome, Brave, Edge on the usual paths and
  `PATH`, then a Playwright download. Nothing found: the file is still validated, the triangle count is printed and
  the command says `npx playwright install chromium` (exit code 3).
- Rendering needs Node 22 or newer (it uses the built-in WebSocket). Validation alone works on Node 20.

## What you get

One PNG, about 2630 px wide, nothing in it depends on the date: face close-ups from six angles, six body views
(standing), the room crop at the app's size and at x3, seated and standing, from the four room azimuths. The header
shows triangles and meshes per pose and, in red, any part that could not be loaded.

## Options

| Option | Effect |
| --- | --- |
| `--out <dir>` | other output folder |
| `--panels` | also write every panel as a PNG: `<out>/<id>/panels/<panel>.png` |
| `--no-render` | validate, print the triangle count of the validated look and of the node assembly, no browser |
| `--force` | render although validation fails (errors still printed, exit code stays 1); for work in progress |
| `--all` | every `characters/<set>/*.json`; sets starting with `_` (templates, `_wip`) are skipped |
| `--layout baseline` | not the sheet: the panel folders of `docs/characters/baseline` for the pixel-diff gate |
| `--variants seated,standing` | with `--layout baseline`; add `mug` and `point` for the standing mug and point poses |
| `--legacy-key <key>` | render a hand-built legacy person from `archive/legacy-people/people` and `standing` |

Exit codes: 0 done, 1 invalid file or a render problem (missing parts included), 2 bad usage or file not found, 3 no
browser.

## Same path as the pixel-diff gate

`--layout baseline` writes `<out>/<seated|standing>/<slug>/<panel>.png` (the standing mug and point poses go to
`standing/<slug>-mug`, as in the baseline). The default `--out` for it is `out/characters/pixel-diff/new`, the folder
`node scripts/characters/pixel-diff.mjs --all` reads:

    node scripts/characters/render-sheet.mjs --all --layout baseline --variants seated,standing,mug,point
    node scripts/characters/pixel-diff.mjs --all

Both in one command, exit 1 while a panel fails and is not waived with the owner's tick (`npm run characters:diff`,
`scripts/characters/migration-gate.mjs`; `--only a,b` restricts the comparison, `--no-render` reuses the renders).

The capture stack is the baseline's (headless Thorium or Chrome, software rasteriser, same flags). Self-check of the
render path against the baseline, byte for byte (33 of 33 panels of Matteo, seated, standing and mug, identical to
`manifest.json` on 2026-12-10):

    node scripts/characters/render-sheet.mjs --legacy-key matteo --layout baseline --variants seated,standing,mug --out <scratch>

## How it works

`scripts/characters/render-sheet.mjs` validates with the shared validator (`src/lib/characters/validate.ts`, loaded
through vite's SSR loader), starts vite in its own process, opens
`/scripts/room3d/habbo/sheet.html?character=<json>&layout=sheet` in the headless browser and reads the PNGs the page
publishes in `window.__sheetResult` (no screenshots). The page (`scripts/room3d/habbo/sheet.ts`) assembles the look
with the runtime assembler and draws it with the app's pixel pass and habbo materials, batching and room head scale.
The page also works by hand in your own browser with `npx vite`: `/scripts/room3d/habbo/sheet.html?character=<slug or
URL-encoded JSON>`. The old `?key=<person>&panel=<name>` protocol and `sheet-capture.mjs` keep working until the legacy
glbs are retired. `render-lib.mjs` holds the browser and vite plumbing.
