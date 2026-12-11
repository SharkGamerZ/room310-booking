# Publishing the repository

This page is for the maintainer who makes the repository public. The public repository starts from **one squashed
commit** made from a checked tree. The private history is not published and is not rewritten.

Why a snapshot and not a cleaned history: the private history holds tool checkpoint refs, stashes and local
branches, among them a committed browser profile (cookies, saved logins, history) and a database backup. They were
never on `main`, but a push of `--all` or a mirror would carry them. A snapshot cannot carry what is not in the tree.

`node scripts/audit-history.mjs` lists everything it finds in the working tree and in the history. Run it first.

## What the public repository contains

- Every tracked file of `main`, with these exceptions (decide before you start, see "What to exclude").
- One commit, authored with the GitHub no-reply address of the maintainer, not a personal address.
- Nothing from `scan/`, `design-shots/`, `backups/`, `.prod-codes`, `.dev.vars`, `STATE.md` or `out/`: they are
  git-ignored, so they are not in the snapshot. Keep them in your private folder.

## What to exclude

Required excludes: **none** at the time of the last audit (2026-12-11). No tracked file holds a secret, a photo of a
person or an absolute home path.

Recommended exclude, an owner decision:

| Path | Why |
|---|---|
| `docs/plans/` | Internal task briefs for the build tools used here. Harmless, but not useful to readers. |

If a later audit lists a tracked file under "owner decision" and the owner says it must not be public, add it to
`EXCLUDES` in step 3. Files that are public on purpose, and stay: `characters/room310/` (names and looks, each with
`consent: true`), `archive/legacy-people/` (the old per-person models, needed by the baseline checks), thumbnails and
baseline PNGs, the D1 database id and Worker name in `wrangler.jsonc` (identifiers, not credentials).

## Pre-flight checklist

Tick every line before step 1. Stop at the first line you cannot tick.

- [ ] You are in the private checkout, on `main`, with a clean tree: `git status --porcelain` prints nothing.
- [ ] `main` is what is deployed. If it is not, deploy first (`npm run deploy`).
- [ ] The gates pass on `main`: `npx tsc --noEmit -p .`, `npx vitest run`, `npm run build`,
      `npm run characters:check`, `npm run part:check`, `node scripts/characters/pack.mjs --check`.
- [ ] `node scripts/audit-history.mjs --secrets-from .` exits 0, and you read the report in `out/audit/`.
- [ ] Every file in `characters/room310/` has `"consent": true` (`npm run characters:check` fails otherwise) and the
      people agreed to be published by name. Someone who joins later sets the field in their own file.
- [ ] The production `OFFICE_CODE` and `ADMIN_CODE` are long random values that are not the development ones
      (`room310` / `admin310`). If you are unsure, rotate them now: `npx wrangler secret put OFFICE_CODE`, then
      `ADMIN_CODE`, and update your private `.prod-codes`.
- [ ] You know your GitHub no-reply address: it is on <https://github.com/settings/emails> and looks like
      `<number>+<username>@users.noreply.github.com`.
- [ ] You decided the excludes above.
- [ ] You accept that the Worker name, the D1 database id and the `workers.dev` host become public.

## Steps

Run these in a shell, in order. Step 0 defines the variables the later steps use.

### 0. Variables

```sh
REPO="$(git rev-parse --show-toplevel)"
SNAP="$REPO/../room310-public-snapshot"
GH_USER="SharkGamerZ"
GH_EMAIL="<the no-reply address from the checklist>"
EXCLUDES=(':(exclude)docs/plans')
```

Set `EXCLUDES=()` to publish everything. `SNAP` must not exist yet.

### 1. Check the starting point

```sh
git -C "$REPO" rev-parse --abbrev-ref HEAD
git -C "$REPO" status --porcelain
```

The first prints `main`, the second prints nothing.

### 2. Rename the private repository so the old history stays private

The public repository takes the name `room310-booking`. On GitHub, open the private repository, Settings, General,
and rename it to `room310-booking-private`. Keep it private. Then point your checkout at it:

```sh
git -C "$REPO" remote set-url origin "https://github.com/$GH_USER/room310-booking-private.git"
```

Do **not** force-push a squashed history over the old repository: GitHub keeps old commits reachable by their hashes
and through pull request refs, so that would not hide anything.

### 3. Export the tracked files of `main` into a new folder

```sh
mkdir "$SNAP"
git -C "$REPO" archive --format=tar HEAD -- . "${EXCLUDES[@]}" | tar -x -C "$SNAP"
```

`git archive` writes only tracked files from the commit. It cannot include ignored files, other branches, stashes or
checkpoint refs.

### 4. Make the one commit

```sh
cd "$SNAP"
git init -b main
git config user.name "$GH_USER"
git config user.email "$GH_EMAIL"
git add --force --all
git commit -m "Room 310 booking: first public release"
```

`--force` is needed: `archive/` is tracked in the private repository but matched by `.gitignore`, and a plain
`git add` would skip it. The message is plain text with no tool attribution and no co-author line.

### 5. Audit and test the snapshot itself

```sh
node scripts/audit-history.mjs --secrets-from "$REPO"
```

It must print `AUDIT OK` and one commit under "Git history". `--secrets-from` lets it search the snapshot for your real
production codes and your wrangler login, which are in the private folder only.

```sh
npm ci
npx tsc --noEmit -p .
npx vitest run
npm run build
npm run characters:check
npm run part:check
node scripts/characters/pack.mjs --check
```

All pass. `git log --oneline` shows one commit and `git log --format='%an <%ae>'` shows only your no-reply address.

### 6. Create the public repository and push

On GitHub, create `SharkGamerZ/room310-booking` as an **empty** repository (no README, no licence, no `.gitignore`).
Keep it private until step 7 is done.

```sh
git remote add origin "https://github.com/$GH_USER/room310-booking.git"
git push -u origin main
```

Push only `main`. Never `git push --all` or `--mirror` from the private checkout.

### 7. Check it on GitHub, then flip it public

- The repository shows one commit and the expected file list. Search it for `/home/`, `.prod-codes`, `@` and
  `password`.
- Settings, Code security: turn on secret scanning and push protection.
- Settings, Branches: protect `main` (pull request required, status checks once `.github/workflows/ci.yml` exists).
- Settings, General: description, topics, then "Change visibility" to public.

### 8. Move your work to the public repository and redeploy

The deploy script refuses unless `HEAD` equals `origin/main`, and the live site must name a commit that exists in the
public repository. The live site today names a private commit, so redeploy from a clone of the public one:

```sh
git clone "https://github.com/$GH_USER/room310-booking.git" "$REPO/../room310-booking"
cd "$REPO/../room310-booking"
npm ci
```

Copy the private files that are git-ignored and that you still need, one at a time, from the old checkout (`cp` only,
the old checkout stays as it is):

```sh
cp "$REPO/.prod-codes" "$REPO/.dev.vars" .
```

Add `scan/`, `design-shots/`, `backups/` and `STATE.md` the same way if you use them. Then:

```sh
npm run deploy
node scripts/verify-live.mjs https://room310-booking.room310.workers.dev --rebuild
```

`verify-live` must pass: the live sha is the public commit. From now on work in the public clone. The old checkout is
an archive of the private history.

## Later

- A person withdraws consent: remove their file in a normal pull request. The old commits still show the name; to
  remove it from history you must rewrite the public history and force-push (for example with `git filter-repo`),
  then ask GitHub support to clear cached views. Say this to people when you ask for consent.
- Run `node scripts/audit-history.mjs` before each release. It also runs against the public history (a few hundred
  commits later it is still seconds).
- A secret reaches the public repository: revoke it first (`wrangler secret put`, rotate the token), then clean.
  Deleting the commit does not make the old value safe.
