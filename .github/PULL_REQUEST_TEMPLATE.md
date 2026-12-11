## What this changes

- [ ] A character look: `characters/<set>/<slug>.json`
- [ ] A part: `parts/<category>/<id>.py` and its built files
- [ ] Docs or tooling only

## Checks

CI runs these on every pull request, none of them needs Blender: `tsc`, `vitest`, `vite build`, the bundle size
budgets, the Habbo room check, `npm run part:check`, `npm run characters:check`, `pack.mjs --check`, the audit
(secrets, home paths, emails, photos), the character pixel diff and the `tv-pi` tests. All must be green to merge.
Run the ones that touch your change before you push:

- [ ] `npm run characters:check` is green
- [ ] `npm run part:check` is green (parts only)
- [ ] `node scripts/characters/pack.mjs --check` is green (looks and parts)
- [ ] `npx tsc --noEmit -p . && npx vitest run` are green (code changes)
- [ ] I looked at the rendered sheet (`npm run character -- <slug>`) or the part preview
- [ ] Parts: I ran `npm run part:build` and `npm run part:pack` and committed the files, or I sent the source only and a maintainer will build it (CI does not run Blender)

## Rules

- [ ] No photo, no image of a real face, and no image file under `characters/` or `parts/`
- [ ] A real name is used only with that person's consent
- [ ] No real logos or trademarks
- [ ] Every new part has `licence='CC0-1.0'` in `META`, and `source='ai-assisted'` if an AI tool helped write it
- [ ] A file in `characters/room310/` has `"consent": true`, set by the person it shows

## Notes for the reviewer

<!-- What should be looked at, any guessed values, known limits. -->
