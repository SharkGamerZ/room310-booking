# Contributing characters

This page is for two kinds of contribution: a **character look** (one JSON file that picks parts and colours) and a
**part** (one wearable thing built from a Python file and Blender). Both are data and code in this repository, so a
pull request is all it takes.

You need `npm install` first. Node 20 is enough to validate. Rendering a sheet needs Node 22 or newer and a
Chrome-family browser. Building a part needs Blender, but you do not need it to contribute a part: **CI does not run
Blender**. Send the part source and a maintainer builds the glb after your pull request (see "Add a part").

Everything you send is published under CC0 1.0, a public domain dedication (see LICENSE-ASSETS).

## Get a character look

A look is `characters/<set>/<slug>.json`. The set is `room310` for the office people. The slug is lowercase letters,
digits and hyphens, and it equals `id` and the file name.

There are three ways to get one:

1. **Hand edit.** Copy `characters/_template.json` to `characters/room310/<slug>.json`, change `$schema` to
   `../schema/character-1.schema.json`, set `id` and `name`, then pick parts. The field reference is
   [characters/README.md](characters/README.md) and the schema is
   `characters/schema/character-1.schema.json`, so an editor with JSON schema support underlines mistakes.
2. **AI prompt.** Copy [docs/characters/AI-PROMPT.md](docs/characters/AI-PROMPT.md) into your own AI chat, add a
   description, and save the JSON object it returns as `characters/room310/<slug>.json`. Attach a photo in that chat
   only: a photo of a person never enters this repository.
3. **In the app.** The character editor has a "Copy as repo file" action that gives you the JSON to save under
   `characters/room310/`.

The template shows the full planned library; this repository may not have every part yet. Use ids that exist in
`parts/index.slim.json` and let the check below name the ones that do not.

## Check and look at a look

    npm run characters:check        # all looks, no browser, works on Node 20
    npm run character -- <slug>     # validate one and render out/characters/<slug>.png

`npm run character` prints the triangle count, renders the sheet and prints the path. Look at the PNG before you
open the pull request. Without a browser it still validates; `out/` is gitignored, so never commit the PNG.

## Add a part

A part is `parts/<category>/<id>.py` with `META` and `build(ctx, **options)`. The contract is
[docs/characters/FORMAT.md](docs/characters/FORMAT.md); the authoring guide is
[docs/characters/PARTS-SDK.md](docs/characters/PARTS-SDK.md). Start from a part that already exists in the same
category.

    npm run part:build -- <id>      # Blender, one part (no id builds them all)
    npm run part:pack               # compress and rewrite the packs and indexes
    npm run part:preview -- <id>    # seated and standing views in design-shots/.scratch/parts-plain
    npm run part:check              # tri budgets, materials, hashes, indexes

The build takes the repository's Blender lock itself. Blender exits 0 even when the script fails, so look for
`Traceback` or `SyntaxError` in the output. Check the preview PNG. A part needs `licence='CC0-1.0'` in `META`; this repository
only merges CC0 parts, so that everything in it stays free to remix. Do not copy real logos or trademarks. It must stay inside the triangle budget and
look right together with a hat and a beard.

## What the pull request contains

- A look: only the new or changed `characters/<set>/<slug>.json`. Attach the rendered sheet to the pull request
  description, never to the repository. Get the person's consent before adding their name; without consent use a
  name they chose. A file in `characters/room310/` (the real office people) must contain `"consent": true`, and
  `npm run characters:check` fails without it. Only the named person may set it.
- A part: the `.py` source is what counts. If you have Blender, also commit everything `part:build` and `part:pack`
  wrote under `parts/` and `public/room3d/habbo/parts/` (the built glbs, the indexes, the packs). If you do not,
  send only the source and a screenshot or description of what it should look like: a maintainer runs the build,
  checks the preview and pushes the built files to your branch or right after the merge. Builds are done by hand on
  purpose, so CI never needs Blender.
- Green `npm run characters:check`, and `npm run part:check` when you touched parts.

Never commit: photos or any image of a real face, images under `characters/` or `parts/`, other people's names
without consent, or someone else's part. The sheet PNG goes in `out/`, which is gitignored.

By opening a pull request you agree to publish your part or look under CC0 1.0.

## AI-assisted parts

A part written with the help of an AI tool is welcome. Put `source='ai-assisted'` in its `META` (next to `author`
and `licence`) and say in the pull request which tool helped. A human must have read the code, built the part and
looked at the preview before sending it, and a maintainer reviews it like any other part. The key is optional (absent
means `human`) and `npm run part:check` rejects any value other than `human` or `ai-assisted`; it is otherwise a label
for reviewers, not a gate. You are responsible for the part being yours to publish under CC0:
no copied logos, no code or shapes taken from sources with another licence.
