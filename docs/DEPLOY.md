# Automatic deploy

Merging a pull request into `main` puts the site live. This page is for the owner: what to set up once, what the
automation does, and how to go back when something is wrong. The workflow is
[`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml).

The old way still works: `npm run deploy` from a clean clone of `main` (see the README). Use it if GitHub is down.

## What happens on a merge

1. A push to `main` starts **CI** (three jobs: Checks, Character pixel diff, Display program).
2. When CI finishes green, **Deploy** starts by itself. A red CI deploys nothing.
3. **Plan** (no secrets): the commit must be in the history of `main`, and each of the three CI jobs must have
   succeeded on exactly that commit.
4. **Deploy** (environment `production`, one at a time):
   1. If a newer commit is already on `main`, this run stops quietly. An old commit never replaces a newer one.
   2. Install and build the commit, check the size budgets. No Cloudflare secret is visible in these steps.
   3. Read which database migrations are already applied, and compare with the files in `migrations/`.
   4. New files in `migrations/`:
      - every statement only **adds** (create table, index, view, add column, insert): the run saves an encrypted
        backup, applies them, and checks that none is left;
      - anything else (drop, delete, update, rename, a table rebuild, a trigger, a pragma, a statement it does not
        know) **stops the run** before the database and the live site are touched. See "A migration that is not
        additive".
   5. `wrangler deploy` with the commit stamped in (`/api/version`, `/version.json`).
   6. `scripts/verify-live.mjs` against the live address, up to 8 tries 15 seconds apart. It passes only when the
      live site reports exactly this commit.

Pull requests never get a secret. CI on a pull request has no access to Cloudflare, and the repository never uses
`pull_request_target`. A test (`tests/workflows.test.ts`) fails if someone adds it, unpins an action, or hands a
secret to a pull request workflow.

## One-time setup (about 15 minutes)

Do these in order. Nothing here is done by the code: GitHub and Cloudflare settings are yours.

1. **Find your Cloudflare account id.** Cloudflare dashboard, Workers & Pages, the account id is on the right of the
   overview page. Copy it.
2. **Create the API token.** Dashboard, My Profile, API Tokens, Create Token, Create Custom Token. Name it
   `room310-github-deploy`. Permissions, exactly these two and nothing else:
   - Account, **Workers Scripts**, **Edit**
   - Account, **D1**, **Edit**

   Account Resources: Include, only your own account. Set an expiry (one year) and put the date in your calendar.
   Do not add zone, DNS, KV, R2, or "All accounts". Create it and copy the value once.

   Not checked on the live account: if the first run fails with an authentication error code, add Account,
   **Account Settings**, **Read**, and nothing more. (The "Edit Cloudflare Workers" template has many extra
   permissions and no D1: do not use it.)
3. **Make a backup passphrase.** A long random phrase, saved in your password manager. It encrypts the database
   backup the workflow stores. The repository is public and any signed in GitHub user can download its artifacts, so
   an unencrypted backup (names, bookings, device tokens) must never be uploaded. The workflow refuses to migrate
   without it.
4. **Create the environment.** GitHub, the repository, Settings, Environments, New environment, name it exactly
   `production`. Then on that page:
   - Deployment branches and tags: Selected branches and tags, add `main`. Nothing else can use the secrets.
   - Optional: Required reviewers, add yourself. Every deploy then waits for your "Approve and deploy" click. Leave
     it off for fully automatic deploys. You can switch it any time without touching a file.
5. **Add the three secrets** on the same page, under Environment secrets (best: only the production job can read
   them). Repository secrets (Settings, Secrets and variables, Actions) also work, but then every workflow could
   read them.

   | Name | Value |
   |---|---|
   | `CLOUDFLARE_API_TOKEN` | the token from step 2 |
   | `CLOUDFLARE_ACCOUNT_ID` | the id from step 1 |
   | `BACKUP_PASSPHRASE` | the passphrase from step 3 |
6. **Check the branch protection of `main`.** Settings, Branches, the rule for `main`:
   - Require a pull request before merging: on.
   - Require approvals: 1, and **Require review from Code Owners**: on (`.github/CODEOWNERS` names you for every
     file). Dismiss stale approvals when new commits are pushed: on.
   - Require status checks: `Checks`, `Character pixel diff`, `Display program (tv-pi)`. Require branches to be up
     to date: on.
   - Require conversation resolution: on.
   - Block force pushes and deletions: on.
   - Do not apply the rules to administrators: leave **off** ("Include administrators" unchecked). Otherwise you
     cannot merge your own pull requests, because nobody else can approve them.
7. **Check the Actions settings.** Settings, Actions, General:
   - Fork pull request workflows: **Require approval for all external contributors**.
   - Fork pull requests: do not send write tokens, do not send secrets (both are the default).
   - Workflow permissions: **Read repository contents** only.
   - Allow actions: you may limit to GitHub-owned actions (only `actions/*` is used).
8. **Colleagues.** The safest way is that they fork the repository and open pull requests: they need no access at
   all. If you add someone as a collaborator, give "Write" at most: the branch protection still blocks them from
   merging, and the `production` environment blocks them from the secrets.
9. **Try it.** Actions, Deploy, Run workflow, branch `main`, leave "sha" empty. Expect: Plan green, Deploy green, a
   line "OK: the live site reports one commit..." in the log. If you added a required reviewer, press the approve
   button when asked.

Done. From now on: merge a pull request, wait a few minutes, check the site.

## Look at a deploy

GitHub, Actions, Deploy, the latest run. The summary at the bottom says what was deployed and how many migrations
ran. A failed run also emails you (GitHub notification settings). The live site shows the commit it was built from
(`/api/version`, the `v<sha>` footer). Check it by hand:

```sh
node scripts/verify-live.mjs https://room310-booking.room310.workers.dev
```

## A migration that is not additive

The run stopped at "Plan the migrations" and printed which statement it does not trust. Nothing was changed. You:

1. Read the file in `migrations/`.
2. Make a backup: `scripts/backup.sh` (needs `wrangler login` on your computer).
3. Apply it: `npx wrangler d1 migrations apply room310 --remote`
4. Run **Deploy** again (Actions, Deploy, Run workflow). It now sees nothing pending and deploys.

Order matters: the live code keeps running on the new schema between steps 3 and 4. Write such migrations so the
old code still works with them, or deploy in two steps.

## Roll back

Pick the quickest that fits.

**A. Redeploy a good commit with the workflow (clean, leaves a trail).** Find the sha of the last good commit on
`main` (GitHub, Commits, copy the full 40 characters). Actions, Deploy, Run workflow, branch `main`, paste it in
"sha". It must be a commit that is in `main` and whose CI was green. Then fix `main` with a revert pull request
(`git revert <bad sha>`), or the next merge deploys the problem again.

Mind the privacy fixes when you go back:
- `df26f9f` or older: the whiteboard is public again and there are no new device notices. Their config also lacks
  `"preview_urls": false`. Wrangler then leaves the choice to Cloudflare, whose default for a Worker on workers.dev is
  on, so expect the addresses of older versions to open (read from wrangler's code, not tried). Turn it off right after:
  dashboard, Workers, room310-booking, Settings, Domains & Routes, Preview URLs. The next deploy of `main` closes it too.
- `fb52bf3`: nothing opens. Unconfirmed devices get one notice per device again, and are not told about a stranger who
  signed in before the member ever did.
- `4c9b080`: the whiteboard stays private and preview addresses stay off, but a stranger's older device can sign out
  a member's newer ones again. Devices that sign in while it runs are "not confirmed" after going forward.

**B. Cloudflare roll back (fastest, a few seconds).** From your own computer, logged in with `wrangler login`:

```sh
npx wrangler deployments list
npx wrangler rollback
```

`rollback` returns to the previous version. To choose one, pass its id from `npx wrangler versions list`:
`npx wrangler rollback <version-id>`. Then look at the site. The next merge deploys the new code again, so also
revert the bad commit.

**The database is not rolled back by either.** Additive migrations are harmless for old code. If data was damaged:

- D1 Time Travel restores the database to a minute in the recent past (7 or 30 days, depending on your plan):
  `npx wrangler d1 time-travel info room310`, then
  `npx wrangler d1 time-travel restore room310 --timestamp=<time>`. Ask before you do this: it undoes bookings made
  since then.
- Or use the encrypted backup of the run that migrated: Actions, that Deploy run, Artifacts, `d1-backup-<sha>`.
  Decrypt it on your computer with the passphrase: `gpg --decrypt d1-backup-<sha>.sql.gpg > backup.sql`. Never
  commit or share the decrypted file. Backups from `scripts/backup.sh` (weekly) are in `backups/`.

## Safety notes

- Secrets only reach the steps that talk to Cloudflare (reading migrations, backup, migrate, deploy). Installing
  packages and building run without them.
- Only code that was merged into `main` after your review is ever run with a secret. A pull request cannot change
  what Deploy does before you merge it, and `.github/` is in `CODEOWNERS`.
- A secret in a log is masked by GitHub, but treat a leaked token as leaked: revoke it in the Cloudflare dashboard,
  create a new one, update the GitHub secret.
- The token can edit the Worker and the database of your account. That is why it is limited to those two
  permissions, to one account, and has an expiry. Rotate it when it expires: create a new token, replace
  `CLOUDFLARE_API_TOKEN`, delete the old one.
- The weekly D1 export blocks writes for a few seconds. The workflow only exports when it is about to migrate.
- Action versions are pinned to commit ids. Dependabot opens a pull request every week to move them forward: read it
  and merge it like any other change.
- Deploys are one at a time. Two merges close together give two deploys, in order; the older one is skipped if the
  newer one is already ahead.

## If the workflow itself is wrong

Edit `.github/workflows/deploy.yml` in a pull request like any file. The helpers it calls are plain Node scripts,
with tests: `scripts/ci/check-ci.mjs`, `scripts/ci/plan-migrations.mjs`, `scripts/lib/migrations.mjs`,
`scripts/lib/ci-status.mjs` and `scripts/deploy.mjs --ci`. Run `npx vitest run tests/migrations-plan.test.ts
tests/workflows.test.ts tests/deploy-script.test.ts` after you change them.
