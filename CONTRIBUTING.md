# Contributing to Room 310

Thanks for helping. This is a small project for one office, and it is meant to be easy to join. You do not need
to know everything: open a pull request, the checks tell you what is missing, and the owner reviews it.

## The short version

1. Get a copy (fork it, or ask the owner to add you).
2. Make a branch, change something, try it on your own computer.
3. Open a pull request. The checks run by themselves.
4. The owner reviews it. When it is merged, **the live site updates by itself** a few minutes later.

So a merged pull request is a live change. Take your time and try it first.

## Run it on your computer

You need Node 22 (see `.nvmrc`) and npm. Node 20 also works for most things.

```sh
git clone https://github.com/SharkGamerZ/room310-booking.git
cd room310-booking
npm install
```

Make a file called `.dev.vars` in the project folder. It stays on your computer (git ignores it). These are
development values only, they open nothing real:

```dotenv
OFFICE_CODE=room310
ADMIN_CODE=admin310
```

Start the app:

```sh
npm run dev
```

Open <http://localhost:8787>. Type any name, use `room310` as the office code. The data is a small database in
`.wrangler/state/`. To start again from empty, stop the app and delete that folder.

To fill it with demo bookings, open a second terminal while the app runs:

```sh
scripts/seed-demo.sh seed
```

and `scripts/seed-demo.sh clear` removes them again. The script only ever talks to your own computer.

`/admin` opens with `admin310`. The character editor is in the menu ("Edit my character").

## Add a character part (a hat, hair, shoes, glasses ...)

A part is a small Python file in `parts/<category>/<id>.py`. Start from a part that already exists in the same
category and change it.

- How to write one: [docs/characters/PARTS-SDK.md](docs/characters/PARTS-SDK.md)
- The rules a part must follow: [docs/characters/FORMAT.md](docs/characters/FORMAT.md)
- The parts that exist: [docs/characters/PARTS-LIBRARY.md](docs/characters/PARTS-LIBRARY.md)
- Step by step, also for a new character look: [CONTRIBUTING-characters.md](CONTRIBUTING-characters.md)

You do not need Blender. If you have it, run `npm run part:build` and `npm run part:pack` and commit what they
write. If you do not, send the `.py` file and say what it should look like: the owner builds it. Everything you add
is published as CC0 (public domain). Use your own idea, not a real logo or someone else's work.

## Make a pull request

1. Branch from `main`: `git switch -c my-change`. One idea per pull request.
2. Change things. Run the checks that fit (next section).
3. Commit with a short plain message, for example `fix: seat 7 label overlaps the desk`.
4. Push and open the pull request on GitHub. The template asks a few questions: answer them.
5. Wait for the checks (a few minutes). If one is red, open it, read the last lines, fix, push again.
6. The owner will review. Small changes requested are normal.

If this is your first pull request from a fork, GitHub may wait for the owner to press "Approve and run" before the
checks start. That is a safety rule for public projects, not a problem with your change.

## What the checks do

They run on every pull request, on GitHub's computers, with no secret and no access to the live site.
All three must be green before the owner can merge.

| Check | What it looks at |
|---|---|
| **Checks** | Types (`tsc`), tests (`vitest`), the build, the size budgets (the room page must stay fast), the room and part checks, the character pack, and the audit for secrets, personal paths, emails and photos in the files and in the history |
| **Character pixel diff** | Draws the office people in a headless browser and compares them with the saved pictures, so a change to a part cannot quietly change someone's look |
| **Display program (tv-pi)** | The tests of the small program that runs the office display |

Run the same on your computer before you push:

```sh
npx tsc --noEmit -p .
npx vitest run
npm run build
npm run characters:check
npm run part:check
node scripts/characters/pack.mjs --check
node scripts/room3d/check-bundle.mjs
node scripts/audit-history.mjs
```

The site must stay fast. If your change makes the main script or the room files bigger, the size check fails:
say why in the pull request, or make it smaller.

## What not to commit

- Passwords, tokens, API keys, the real office code, the admin code: never, not even "temporarily". A pushed secret
  is public at once, and deleting the commit does not make it safe. If it happens, tell the owner right away.
- The `.dev.vars` file, `.env` files, database files, backups.
- Photos or any image of a real person. Not in the code, not in a character, not in the pull request.
- Real names of people who did not agree to it.
- Your own computer's paths (`/home/you/...`) or your email address in files.
- Big generated files, screenshots, or the `dist/` and `out/` folders (git ignores them already).
- Someone else's work without its licence, real logos and trademarks.

## Database changes

A new file in `migrations/` changes the live database. Adding things (a table, a column, an index) is applied by the
deploy itself. Anything that drops, deletes or rewrites data is stopped and applied by hand by the owner. Say clearly
in the pull request what the migration does, and never edit a migration that is already in `main`: add a new one.

## Ideas and bugs

Use the Issues tab: there are forms for a bug, an idea, a new character look and a new part. Do not put codes or
private details in an issue: it is public.

## Be kind

Be friendly and patient. This is an office project: we work next to each other.
