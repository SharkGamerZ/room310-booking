# Room 310 seat booking

A small web app to book seats in one university office: 5 desks, 10 seats, Monday to Friday, by hour, by day or by
week. No accounts and no passwords: you type your name once and the office code your lab gave you.

It also draws the room. There is a 2D floor plan, an opt-in 3D room with small pixel-art people, an office display
page (`/tv`), a whiteboard, simple stats, and a character editor where everyone dresses their own person from a
library of parts.

The code runs on Cloudflare Workers with a D1 database, which fits the free plan for an office this size.

- Stack: Svelte 5, Vite, TypeScript, three.js, Hono, Cloudflare Workers and D1.
- Live copy of the original office: <https://room310-booking.room310.workers.dev>
- Booking rules are plain functions in `worker/rules.ts`, unit tested, with no database imports.
- The live site shows the commit it was built from (`/api/version`, `/version.json`, and the `v<sha>` footer), and
  [`scripts/verify-live.mjs`](scripts/verify-live.mjs) checks that it matches this repository.

## Set up

You need Node 20 or newer and npm.

```sh
git clone https://github.com/SharkGamerZ/room310-booking.git
cd room310-booking
npm install
```

## Run it locally

Create `.dev.vars` in the project folder (it is git-ignored). These are development values only:

```dotenv
OFFICE_CODE=room310
ADMIN_CODE=admin310
```

`OFFICE_CODE` is asked on the join screen. `ADMIN_CODE` unlocks `/admin`.
Office presence (opt-in, [docs/presence.md](docs/presence.md)) is off. To try it locally add `PRESENCE_ENABLED=on` and
`PRESENCE_SECRET=` with any long random text (16 characters or more); without both, those endpoints answer 503.

```sh
npm run dev
```

This builds the app, applies the migrations to a local D1 database and starts `wrangler dev`. Open
<http://localhost:8787>. The local database lives in `.wrangler/state/` (git-ignored): stop the server and remove that
folder to start again from an empty database.

`scripts/seed-demo.sh` fills a local server with demo bookings. It refuses to run against anything that is not local.

## Test

```sh
npx tsc --noEmit -p .                  # types
npx vitest run                         # unit and worker tests
npm run build                          # production build into dist/
npm run characters:check               # every character file against the schema and the part library
npm run part:check                     # part sources, built glbs, indexes and hashes agree
node scripts/characters/pack.mjs --check   # the roster pack and characters.json are up to date
node scripts/room3d/check-bundle.mjs   # chunk size budgets
```

`scripts/deploy.mjs` runs all of these before it deploys.

### CI

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every pull request and every push to `main`, on Node 22
(`.nvmrc`) and Python 3.12. It has three jobs:

- **Checks:** `npm ci`, the commands above, `python3 -I scripts/room3d/habbo/check.py` and
  `node scripts/audit-history.mjs` (secrets, home paths, emails and photos, in the tree and the full history).
- **Character pixel diff:** `npm run characters:diff` renders the roster in headless Chrome with software GL and
  compares it with the baseline images.
- **Display program:** the `tv-pi` tests with `SDL_VIDEODRIVER=dummy` and the pinned pygame.

CI never runs Blender: parts are built by a maintainer and committed as glb files. A pull request merges only when
all three jobs are green.

## Deploy to your own Cloudflare account

You need a free Cloudflare account. The name `room310-booking` and the D1 id in `wrangler.jsonc` belong to the
original office: use your own.

1. Log in: `npx wrangler login`
2. Create the database: `npx wrangler d1 create room310`, then put the `database_id` it prints into `wrangler.jsonc`.
3. Create the tables: `npx wrangler d1 migrations apply room310 --remote`
4. Set the two secrets (Wrangler asks for each value). Use long random values, not the development ones:

   ```sh
   npx wrangler secret put OFFICE_CODE
   npx wrangler secret put ADMIN_CODE
   ```

5. Deploy: `npm run deploy` (same as `node scripts/deploy.mjs`).

The deploy script is deliberately strict. It refuses unless the working tree is clean, the branch is `main`, `HEAD`
equals `origin/main`, and every check above passes. It builds, stamps the commit into `dist/version.json` and
`/api/version`, then runs `wrangler deploy`. `node scripts/deploy.mjs --dry-run` runs every gate and prints the
deploy command without deploying. New migrations are applied by hand (step 3) before a deploy that needs them.

The original office deploys automatically: merging to `main` runs
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). Setup, migrations and roll back:
[docs/DEPLOY.md](docs/DEPLOY.md). How to send a change: [CONTRIBUTING.md](CONTRIBUTING.md).

`scripts/backup.sh` exports the remote database into `backups/` (git-ignored). Run it from a timer if you want
backups.

## Check that a live site matches this repository

```sh
node scripts/verify-live.mjs https://your-worker.workers.dev
node scripts/verify-live.mjs https://your-worker.workers.dev --rebuild
```

The first form compares `/api/version`, `/version.json` and `origin/main`. `--rebuild` also clones that commit,
builds it and compares the hash of every asset (best effort: it needs the same Node and the lockfile). The part and
character files are committed as built glbs and JSON, so Blender is not needed to verify.

## Make your own character

Everyone in the room is drawn from a character file: one small JSON file that picks parts (hair, top, shoes ...) and
colours. You can make one three ways:

- in the app: sign in, open the menu and choose "Edit my character";
- by hand, from `characters/_template.json`;
- with an AI chat, using the prompt in [docs/characters/AI-PROMPT.md](docs/characters/AI-PROMPT.md).

Start with [CONTRIBUTING-characters.md](CONTRIBUTING-characters.md). More:

- [characters/README.md](characters/README.md): every field of a character file
- [docs/characters/FORMAT.md](docs/characters/FORMAT.md): the file format and the rules behind it
- [docs/characters/PARTS-LIBRARY.md](docs/characters/PARTS-LIBRARY.md): the parts that exist
- [docs/characters/PARTS-SDK.md](docs/characters/PARTS-SDK.md): how to write a new part
- [docs/characters/RENDER-SHEET.md](docs/characters/RENDER-SHEET.md): see your character before you send it

Parts need Blender to build. CI does not run Blender: a contributor sends the part source (`parts/<category>/<id>.py`)
and a maintainer builds the glb after the pull request is merged or approved. Photos of real people never go into this
repository.

## Project layout

```
src/                    Svelte app: components, plan and 3D room code, character library
worker/                 Hono API (bookings, looks, admin, display, whiteboard, version) and the booking rules
migrations/             D1 schema, applied in file name order
characters/             character files, schema, template
parts/                  part sources (Python, built with Blender) and the part indexes
public/room3d/          built 3D files (room, parts, packs) served as static assets
scripts/                deploy, verify-live, backup, part and character tools, audit
tv-pi/                  small display client for a Raspberry Pi
docs/                   format, SDK, design notes, specs and plans
```

## Publishing a copy of this repository

Maintainers: [docs/PUBLISHING.md](docs/PUBLISHING.md) has the pre-flight checklist and the steps for a clean public
snapshot. `node scripts/audit-history.mjs` scans the working tree and the git history for secrets, home paths,
emails and photos.

## Licence

- Code: MIT, see [LICENSE](LICENSE).
- Parts, character files and the art built from them: CC0 1.0 (public domain), see [LICENSE-ASSETS](LICENSE-ASSETS).

Copyright holder for both: "Room 310 contributors".
