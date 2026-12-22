# Office presence ("Detect me in the office")

Opt-in. A person registers a laptop; an Orange Pi on the office **cable** network notices it and the site keeps
**when that person was first and last seen each day**. The office screen shows who is in. Nothing is released, moved or
cancelled because of it: no-shows are only a log in the admin page.

## What is kept, and what is not

| Kept | Where | How long |
| --- | --- | --- |
| A laptop: label, last two bytes of its cable address (`..:ee:ff`), and `HMAC-SHA256` of the address under a key derived from the secret `PRESENCE_SECRET` | `presence_devices` | until the person deletes it, or the person is deleted |
| Per person and Rome day: `first_seen`, `last_seen` | `presence_days` | 90 days, or until the person deletes it |
| A 6 character enrol code | `presence_enroll_codes` | 10 minutes, once |
| The last report of each Pi: interface, address range, how many machines it saw, how many enrolled people matched, version | `presence_status` | replaced by the next report |
| Pi tokens (SHA-256 only) and pairings | `presence_tokens`, `presence_pairings` | until revoked; pairings are removed a day after they expire |
| Rate-limit rows (hashed key, time) | `presence_limits` | 10 minutes |

Never kept: the full address of any laptop (the worker never holds it after the enrol request), the address of anybody who
did not enrol (the Pi reports only hashes that match an enrolled laptop), a minute-by-minute trail, Wi-Fi addresses,
and anything while the office is closed for the night (reports outside 06:00 to 22:00 Rome time are not recorded).

The Pi is trusted with the **cable network**: it can see every machine there. Its code only reports matches.

## Who sees it

- The person: their laptops and "Seen today 08:52 to now" (account menu, "Detect me in the office").
- The office screen (`/tv2d`): the names of people seen in the last 10 minutes (a dot in the table for booked people, "also in: ..." for others).
- The admin page, "Office presence": who was seen on a day, who was booked but **not** seen (only people who enrolled a laptop), diagnostics of the Pi.

## Switch it off

- **One person:** account menu, "Detect me in the office", "Remove" on a laptop, or "Forget everything" (laptops, seen times, open codes). Removing the last laptop also removes the seen times.
- **The Pi:** admin page, "Pis with access", "Revoke". Without a valid token the Pi gets 401 and nothing is recorded.
- **Everything:** the worker variable `PRESENCE_ENABLED` in `wrangler.jsonc`. Unless it is exactly `on`, every presence endpoint (pairing included) answers 503 before it touches the database, the admin card says it is off and the screen shows no one. **It is `off` now.** Set it to `on`, put the menu line in `src/components/Main.svelte` back, and deploy to bring the feature back. The tables stay until you delete the rows:
  `DELETE FROM presence_devices; DELETE FROM presence_days;` (and the other `presence_*` tables).
- A person deleted or merged by the admin takes (delete) or passes on (merge: laptops follow, seen times of the merged person go) their presence data.

Changing `PRESENCE_SECRET` makes all enrolled laptops stop matching (the stored hashes are keyed with it): they must register again.

## Set up (owner)

1. Apply the migration `migrations/0011_presence.sql` (additive; the app works before and after).
2. Set `PRESENCE_ENABLED` to `on` in `wrangler.jsonc` and run `wrangler secret put PRESENCE_SECRET` with a long random text (at least 16 characters). For local dev add `PRESENCE_SECRET=` and any long text to `.dev.vars` (see the README).
3. On the Pi, the display-access service pairs itself: `POST /api/presence/pair` shows a code in its log; in the admin page tap **Approve** if the code matches.

## Worker interface

Everything is under `/api/presence/` (Pi and people) and `/api/admin/presence/` (admin). Code: `worker/presence.ts`, `worker/presence-core.ts`.

Pi:

- `POST /api/presence/pair {deviceName}` -> `{pairId, code, pollAfter}`. No auth, 6 per 10 minutes per address, at most 20 waiting, expires in 30 minutes.
- `GET /api/presence/pair/:pairId` -> `202 {status:"pending"}`, `200 {token}` (once), `410` (expired, refused, or token already collected: pair again).
- `GET /api/presence/targets` (Bearer) -> `{salt, key, hashes, intervalSec: 120, enrollCodes: [{code, expiresAt}]}`
- `POST /api/presence/report {at, iface:{name,cidr,mac}, seen:[hash], neighbours, version}` (Bearer) -> `{ok:true}`. Time of record is the server's, not `at`.
- `POST /api/presence/enroll/finish {code, mac, label?}` (Bearer) -> `{ok, name}`. 409 `mac_taken` if another person has that laptop, 404 `unknown_code` (10 wrong guesses lock the token for 10 minutes).

People (session cookie): `GET /api/presence/me`, `POST /api/presence/enroll/start {label, consent:true}` -> `{code, expiresAt, piUrl|null}`, `POST /api/presence/devices {mac, label, consent:true}`, `DELETE /api/presence/devices/:id`, `DELETE /api/presence/me`.

Display: `GET /api/tv/pi` has `present: [{name, since}]` (`since` is the ISO time of the first sighting today).

Unless `PRESENCE_ENABLED` is `on`, without `PRESENCE_SECRET`, or before the migration, every one of these answers `503 presence_unavailable`.

### Hashes (what the Pi must compute)

The worker has no address to salt, so the Pi gets a **key** and hashes the same way the worker stored it:

```
key       = targets.key                                  (hex text, 64 chars)
stored    = hex(HMAC-SHA256(key as UTF-8 text, "aa:bb:cc:dd:ee:ff"))     lower-case colon form
wire hash = hex(SHA-256(salt + ":" + stored))            salt = targets.salt (32 hex chars, changes every Rome day)
```

Report the wire hashes of the machines seen that are in `targets.hashes`. The worker also accepts yesterday's salt so a Pi that
has not refreshed across midnight still matches. Worked example (worker secret `example-secret-for-the-docs-0000`, day `2026-12-18`):

```
key       f6ea8899c35bffd5616a34ced281e752cfec344a6fc413ecd6cf4f2bd17845c9
salt      aa58e7c79b286c75be9c06d2cb327d62
stored    9c7a42e57ed623c1d4a4d3893ece0ceb89712c8a37e85da7f0626d8cb02ae283      (mac aa:bb:cc:dd:ee:ff)
wire hash 4da6b1ab2e52df532935fcf61413ae9ad5774ae507f9614c5667be96fee97494
```

`worker/presence.test.ts` checks this example.
