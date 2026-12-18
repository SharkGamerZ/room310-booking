# Plugin system: design study

Round 1214, stream W26. A study only: no app code, no schema change. It answers one owner question:
"Can colleagues personalise Room 310 (their own corner, room objects, widgets, effects, character
extras, small games, bots that react to bookings) without changing the source for everyone? Francesco
suggested Lua. Does that make sense?"

Short answer: **yes to a plugin system, no to Lua as the first step.** Start with reviewed plugin
packs that are mostly data (a manifest plus assets plus declarative rules). Add a sandboxed JavaScript
tier later for widgets and small games. Keep arbitrary code off Cloudflare. Let bots that need real code
live outside the Worker and read a feed. Lua can be added later as a second language over the same API
if someone really wants to write it, but the language is not what makes plugins safe or fast.

Sections: 1 ideas, 2 how the app is built today (what a plugin can hook), 3 threat model, 4 options
compared, 5 recommendation and phases, 6 manifest, 7 API surface, 8 permissions, 9 install and review,
10 events from the W24 history log, 11 speed budget, 12 open questions, 13 sources.

## 1. What people would want to build

Ten people, one PhD office, all technical. They will not build an app store. They will build small,
funny, useful things for each other, and a few things for themselves. Fourteen concrete ideas,
grouped by where they run. The tag says which options can carry the idea (D declarative, S script).

### Browser UI (the phone and desktop app)

| # | Idea | What it does | Needs |
|---|---|---|---|
| 1 | **My corner** | A card in the You tab: own greeting, accent colour, a pinned quote or link list, a countdown ("thesis due in 41 days"). | D |
| 2 | **Theme pack** | Colour tokens and a font for the app (Tokyo Night, Sapienza red, high contrast). Only the existing CSS variables can change. | D |
| 3 | **Seat neighbours** | "Today you sit next to Chiara. You last shared a desk row 3 weeks ago." Read-only, from the week data and history. | S (or D with a built-in query) |
| 4 | **Badge pack** | Extra cosmetic badges computed from the personal stats that already exist (first booking before 08:00, 5 Fridays in a row). | D or S |
| 5 | **Office 2048 / daily word** | A small game in its own slot. Local high score first. A shared leaderboard needs storage, so it comes later. | S |

### Room 3D scene (the Habbo room)

| # | Idea | What it does | Needs |
|---|---|---|---|
| 6 | **Desk decor** | A mug, a plant, a rubber duck or a sticker on your monitor, from a fixed library of props at named anchors (desk A, seat 4). Seen by you, or by everybody if the owner turns it on office-wide. | D |
| 7 | **Event effects** | Confetti over the seat when someone books for a Friday, balloons on a birthday, a "welcome back" sparkle when a person returns from away. Uses the existing sparkle and arrive effects. | D (rule: on event, play effect) |
| 8 | **Room pet** | A cat that walks between a few anchors, like the display's visitors. The host moves it; the plugin only names the path and the speed. | D |
| 9 | **Character extras** | Santa hat for everyone in December, costume Fridays, a crown on the person who has the longest streak. Uses parts that already exist in the character library. New parts still go through the character part flow (Blender, PR). | D |
| 10 | **Monitor wallpapers** | Which of the six screen kinds (code, terminal, slides, paper, plot, browser) your seat monitor shows. | D |

### Office display (`/tv2d` on the Orange Pi)

| # | Idea | What it does | Needs |
|---|---|---|---|
| 11 | **Deadline ticker** | A tile with the next conference deadlines and days left. The list lives in the manifest. | D |
| 12 | **Chatty visitors** | Phrase packs for the walking visitors ("Is the 3D printer free?"). Same idea as the easter-egg table in `src/tv/easter-eggs.ts`. | D |

### Server-side reactions (events from the history log)

| # | Idea | What it does | Needs |
|---|---|---|---|
| 13 | **Seat alert** | A push message ("Seat 4 is free tomorrow, Francesco is away") to a group chat when a fixed-seat owner frees a day. | D rule plus one outgoing webhook |
| 14 | **Morning digest** | 08:30 message: who is in today, free seats, closed days. | D rule plus the cron the Worker already may use |

Not planned as a plugin: anything that books, cancels or moves for somebody else, anything that needs
passwords or tokens, anything that records presence (that is W27's study).

Two things stand out. First, 11 of the 14 ideas need no code at all, only a vocabulary: anchors, props,
effects, tiles, rules, templates. Second, only #3, #4 and #5 want real logic, and they only need it in
the browser. That shapes everything below.

## 2. How the app is built today (what a plugin can hook)

Facts from the repository at `ad52c42`.

- **Front end.** Svelte 5 single page app. Main bundle is small (about 41 KB gzip in a build snapshot;
  re-measure before any decision). The 3D room is a lazy chunk (`src/lib/room3d/index.ts`, about 101 KB
  gzip per the W20 notes, budget 180 KB enforced by `scripts/room3d/check-bundle.mjs`). Characters come
  from a roster pack (about 555 KB gzip) and `index.room.json` (4.7 KB gzip, W17). The owner rule is that
  none of that grows without numbers.
- **Room scene.** three.js. `RoomExtras` in `src/lib/room3d/index.ts` is an existing extension point (the
  display's walking visitors use it): it gets the room root node, the scene, the loader and a frame
  request, and has a `tick(seconds)` that returns "next tick wanted in ms or null". `life.ts` has the
  tree lights, snow, arrive, leave and sparkle effects. `screens.ts` has the six screen kinds. `spec.ts`
  names the desks, seats and objects, so named anchors already exist. `idle-schedule.ts` keeps the loop
  slow when nothing moves.
- **Live updates.** No WebSocket. `src/lib/live.ts` polls `/api/version` (10 s, 30 s when idle, capped
  at 8000 per day) and the app refetches the week when the counter moves.
- **Worker.** Hono on Cloudflare Workers with D1. Static files are served by Cloudflare itself
  (`run_worker_first: ["/api/*"]`). Auth is a device token in an **httpOnly, Secure, SameSite=Lax
  cookie** (`room310_session`), looked up by hash. Admin is a second httpOnly cookie. There is no CORS
  configuration, so other sites cannot read API answers.
- **Events.** The append-only `events` table (migration 0008, W1) holds `at, person_id, action, seat, date,
  detail, actor, person_name, booking_id, device, quiet`. Actions today include `join, book, cancel, move,
  away, undo_away, cut, link, logout, color, whiteboard_save, look_saved, display_login` and a family of
  `admin_*`. `quiet = 1` rows do not move the live counter. W24 extends this log; this study only
  reads it.
- **Display.** `/tv2d` is a Canvas 2D page in a Chromium kiosk on the Orange Pi (about 3 to 10 percent
  CPU, so a plugin there must be nearly free). The `tv-pi` pygame client has no browser and cannot run
  plugins at all.
- **Static headers.** `public/_headers` sets only `nosniff` and `Referrer-Policy`. There is no
  Content-Security-Policy, because the kiosk shows `/tv2d` in an iframe. A CSP for one path (a plugin
  frame) is possible without touching the rest.
- **Pull requests.** The character system already works as a plugin system in miniature: a contributor
  sends a JSON file or a part source, CI validates it with a schema, a maintainer merges, auto deploy
  ships it (W25). Plugins should reuse that road.

## 3. Threat model

Who writes plugins: ten colleagues the owner knows. Who installs them: the same people. So this is not
"strangers upload code to the internet". The realistic risks, from most to least likely:

| Risk | Example | What stops it |
|---|---|---|
| Honest mistake | Infinite loop, a plugin that allocates in a render loop, a typo that throws on every poll. | Time and size budgets, a watchdog, per-plugin error isolation, a `?plugins=0` escape hatch. |
| Slows everyone | A plugin loads a 2 MB model or polls every second. | Plugins load lazily, only for people who enabled them. Hard asset caps. Review. |
| Acts as you | Script on the app origin calls `POST /api/bookings` or `/api/away` with your cookie. The cookie is httpOnly, so it cannot be **read**, but same-origin `fetch` **uses** it. If the admin has the admin cookie in the same browser, a same-origin script can call `/api/admin/*` too. | Plugin code never runs on the app origin (section 4). Writes are not in the API. |
| Reads what it should not | Device hints, admin history, other people's private stats. | The host passes plugins only data every member already sees on the map. |
| Leaks out | Script sends the week to an outside server. | Plugin frame has no network (CSP `connect-src 'none'`); review. Data it can see is already public inside the office. |
| Hostile colleague | Obfuscated code that passes review. | Review checklist, size caps, no minified code, plus the runtime sandbox. This is why review alone is not enough once code runs. |
| Supply chain | A plugin imports an npm package that turns bad. | Plugins are single files with no imports. CI rejects `import` and `require`. |

Answers to the three cases the owner named:

- **Steal device tokens:** already impossible to read (httpOnly). The danger is *use*, so plugin code
  must not be same-origin with the API.
- **Book for others:** the API only books for the signed-in person (plus guests under your own name), so
  the realistic abuse is booking **as you**. The plugin API has no write calls, and plugin code has no
  cookie and no network.
- **Break the room:** budgets (nodes, triangles, tick rate, bytes), a watchdog that kills a frozen
  plugin, a per-user "turn all plugins off" switch, and an owner kill switch.

## 4. Options compared

Seven ways to run plugin logic, plus the plain-PR baseline. "Free plan" facts come from Cloudflare's
own documentation (section 13): 10 ms CPU per request, 128 MB memory, 50 subrequests per request, 5 cron
triggers per account, and **`eval`, `new Function` and compiling WebAssembly from bytes are not
allowed** inside a deployed Worker. Dynamic Workers (the Worker Loader that does run untrusted code at
the edge) is **Workers Paid only** (it is not on the free plan the office uses).

### 4.1 Lua

**In the browser.** Two engines.

- *fengari*: a Lua 5.3 VM written in JavaScript. About 69 KB gzip. Slower (a heap sort benchmark in the
  wasmoon README: 390 ms against 15 ms).
- *wasmoon*: the official Lua 5.4 compiled to WebAssembly. About 130 KB gzip. Fast. The repository's last
  push I could see was February 2025, so check that it is alive before depending on it.

Both are lazy-loadable, so people without Lua plugins never download them. A Lua VM is **not a sandbox
by itself**: the safety comes from the global table you hand the script. You must strip `io`, `os`,
`debug`, `load`, `dofile`, `require` and anything else that reaches the host, and one leftover function
defeats the whole VM (Luau's embedding guide and the lua-users sandbox page say the same). The engines
also need a time limit: plain Lua has an instruction-count hook (`debug.sethook`), but I did not verify
how cleanly wasmoon exposes it, so treat "kill a runaway Lua script" as something to prototype.

Lua also does not touch three.js or the DOM. Everything still goes through the host API (section 7), and
that API is the real work. In other words Lua replaces the *language* of a script tier, and saves nothing
on the hard part.

**On Workers.** Lua code is just data, so running it is not blocked by the no-eval rule. The interpreter
would have to be bundled as a precompiled `.wasm` module (allowed) and instantiated per isolate. The cost
of instantiating a 130 KB wasm VM against a 10 ms free CPU budget is **unmeasured here**; it could eat a
large part of the budget on a cold start. It would also run inside the Worker's isolate with access to
`env.DB` unless wrapped very carefully. Not recommended on the free plan.

**Fun to write:** high for Francesco, and Lua is a very small language to learn. Fewer examples on the web than
JavaScript, so AI-assisted writing (which the office already uses for characters) is weaker.

### 4.2 Plain JavaScript or TypeScript

Three ways to isolate it.

1. **Sandboxed iframe, opaque origin, `postMessage`.** `<iframe sandbox="allow-scripts">` (no
   `allow-same-origin`) gets a unique origin: it cannot read the app's storage, cannot use the app's cookies
   (a request from an opaque origin is cross-site, so `SameSite=Lax` cookies are not sent), and cannot read
   API answers (no CORS headers exist). MDN warns that `allow-scripts` together with `allow-same-origin`
   lets the frame remove its own sandbox, so that pair must never be used. To stop outside network access,
   serve the frame page from one path with its own header
   `Content-Security-Policy: sandbox allow-scripts; default-src 'none'; script-src 'unsafe-eval' ...;
   connect-src 'none'` (Cloudflare reads this from `public/_headers`, per path, and the kiosk's iframe of
   `/tv2d` is untouched). Browser engines are the isolation, and they are well tested: Figma's blog uses the
   same argument for its plugin UI. Limits: the frame is full speed V8, so it can burn CPU. You can only
   watch it with a heartbeat and kill the frame. It cannot draw into the three.js scene; it sends scene
   commands as messages and the host executes them. A frame costs memory (about a page's worth), so
   cap the number of frames.
2. **QuickJS compiled to WebAssembly** (`quickjs-emscripten`). A JS interpreter in wasm: no network, no DOM,
   nothing unless the host injects it. It has memory limit, stack limit and an interrupt handler for time
   limits built in. Figma moved its main-thread plugin logic to QuickJS after a Realms-based sandbox
   (reported sandbox escapes soon after launch; the secondary source is not authoritative on the timing).
   Costs: a few hundred KB of wasm (not measured here; measure before choosing), an interpreter is far
   slower than V8, and every host call crosses a marshalling boundary. Good for small event handlers in
   the scene, bad for anything per frame.
3. **ShadowRealm.** A TC39 proposal for a fresh global in the same thread. As far as I can find, the
   proposal is not past stage 2.7 and browsers do not ship it, so it is not a choice for 2026 production.
   Revisit in a year.

A plain **Web Worker** on the app origin is *not* enough: it is same-origin, has `fetch`, and the cookie
goes with it. Rejected.

On Workers none of these run: no `eval`, and a loader exists only on the paid plan.

**Fun to write:** highest. Everyone knows JavaScript, AI chats write it well, and the browser dev tools
debug it. Typed SDK file and a `npm run plugin:dev` page would make the loop short.

### 4.3 WebAssembly components

The Component Model with WIT interfaces is the "right" long-term sandbox: typed, language-neutral, small
attack surface. Today it is the wrong tool for this office. Browsers do not run components natively (the
Bytecode Alliance says it cannot declare 1.0 without two engines doing so), and `jco` browser support is
marked experimental and not for production. Authoring needs Rust, Go, C or a toolchain that targets
components. The ten colleagues will not do that for a mug on a desk. Revisit only if the plugin ecosystem
ever grows well beyond this office.

### 4.4 Declarative only: manifest, rules and asset packs

Plugins are data: JSON manifest, a few small assets, and rules of the form "on this event, with this
filter, do this action from a fixed list". The host owns all code. This is how the room is already
extended (character files, looks, the easter-egg table, theme tokens).

- **Safety:** best. There is nothing to escape from; the worst a bad manifest can do is show a wrong
  label, and size caps bound that.
- **Speed:** best. No VM, no frame. A few hundred bytes of JSON per plugin, parsed only when enabled.
- **Effort:** moderate: you design a good vocabulary once (section 7), and every new idea that needs a new
  verb needs a host change. That is also the safety property.
- **Fun:** high for ideas 1, 2, 6 to 12. Not enough for games and clever widgets.
- **Workers:** fine. A rule table imported at build time is plain JSON in the bundle, matched in
  microseconds. No eval.

### 4.5 Plugins are just PRs in a `plugins/` folder

Not an alternative to the others but the **trust gate** every option needs. Used alone, a "plugin" is
code that is compiled into the app for everybody (full privileges, same origin, same bundle). It is the
simplest thing and the least safe: one reviewed line can call the API as the signed-in person, and it makes
every plugin part of everyone's bundle unless you add lazy loading. Fine for the owner's own work, wrong as the
colleague road. Keep the folder and review, but run what comes out of it through a runtime that
confines it.

### 4.6 Side by side

Scores: 5 best, 1 worst. "Speed" is the cost for people who do **not** use plugins (their room must not
get slower) and the extra cost for people who do.

| Option | Safety | Speed (non-users / users) | Effort to build | Fun to write | Free-plan Workers fit |
|---|---|---|---|---|---|
| Declarative packs | 5 | 5 / 5 | 3 | 3 | 5 |
| JS in sandboxed iframe (CSP sandbox) | 4 | 5 / 3 | 3 | 5 | n/a (browser only) |
| JS in QuickJS-wasm | 4 | 5 / 3 (heavier download, slower code) | 2 | 5 | 2 (wasm size and CPU unmeasured) |
| Lua in fengari (JS) | 3 (you build the env, one leak breaks it) | 5 / 3 (69 KB gz, slow) | 2 | 4 | 1 |
| Lua in wasmoon (wasm) | 3 | 5 / 3 (130 KB gz) | 2 | 4 | 2 (instantiate cost unknown) |
| ShadowRealm | not shipped | not shipped | n/a | n/a | n/a |
| Wasm components | 5 | 4 / 3 | 1 | 2 | 1 |
| PR code into the bundle | 2 (full privileges) | 2 / 2 (everyone ships it) unless made lazy | 5 | 4 | 3 (bundle only, reviewed) |

The decisive points:

1. **Safety lives in the host API and the boundary, not in the language.** Lua, JS and QuickJS all need
   the same narrow API and the same budgets. Pick the language last.
2. **The free Workers plan cannot run plugin code.** No `eval`, no Dynamic Workers (paid), 10 ms CPU. So
   anything server-side is either declarative rules, or code outside Cloudflare that reads a feed.
3. **Every extra VM is a download.** Lua is 69 to 130 KB gzip, on a main bundle of about 41 KB. Lazily
   loaded it is fine. Eagerly loaded it is not.

## 5. Recommendation and phased plan

**Declarative packs first, a sandboxed JavaScript tier second, bots through a feed, Lua only if it is
asked for.** Every phase is reviewed through a PR into `plugins/<id>/` and ships with auto deploy (W25).

### Phase 1: "Packs" (small and safe, no plugin code runs)

Scope:

- Manifest schema (section 6), JSON Schema in `plugins/plugin.schema.json`, validated in CI with `ajv`
  (already a dev dependency), same style as `characters:check`.
- `plugins/<id>/plugin.json` plus optional `assets/` (small PNG, SVG, a prop glb at most 24 KB from the
  existing prop library only).
- Host loader: one lazy chunk `plugin-host`, loaded after first paint via `requestIdleCallback`, only if
  the person has a plugin enabled. Not imported from the main bundle or the room chunk.
- Contribution kinds: `theme` tokens, `card` (You tab or Stats, with a tiny escaped template and data
  bindings), `props` on anchors, `effects` bound to events, `chips` (emoji next to a name chip),
  `screens` (monitor kind), `tv.tiles` and `tv.phrases`.
- Enable: **per device**, in `localStorage`, from a small "Plugins" page in the account menu. Office-wide
  defaults come from a file `plugins/office.json` (committed by the owner, applied on the next deploy).
- Events: derived in the browser by diffing the week the app already fetches (no server change).
- First example plugins: ideas 1, 2, 6, 7, 11.
- Size: about 3 to 4 working days with an agent, one extra Vitest suite, one bundle check.

Why this first: it covers 11 of the 14 ideas, adds nothing to the room path, and teaches us what the
vocabulary should contain before any code tier exists.

### Phase 2: "Scripts in a box" and server rules

- **Script tier.** `tier: "script"` plugins ship one JS file. They run in a sandboxed iframe served from
  `/plugin-frame/` with a CSP header (`sandbox allow-scripts`, `connect-src 'none'`, no `allow-same-origin`).
  The host speaks a small `postMessage` protocol (section 7): events in, read-only data in,
  slot render requests and scene commands out. Heartbeat watchdog, one frame per active plugin at most,
  three frames per page.
- **UI slots** for scripts: You card, Stats card, a "Corner" page, a toast. Scene commands only from the
  same list as declarative effects (add prop, play effect, set screen, chip). No per-frame callbacks.
- **Per-person settings on the server.** A small table `plugin_prefs(person_id, plugin_id, enabled,
  settings_json)` and an office table `plugin_office(plugin_id, enabled)` that is also the **kill switch**
  (a new migration, numbered after whatever W24 uses). `/api/me` gains a short `plugins` list (a few dozen
  bytes). Admin page toggles them.
- **Server rules.** Declarative rules in the manifest (`on`, `where`, `do: notify`) compiled at build time
  into a JSON constant in the Worker. After an event is written, `ctx.waitUntil(deliver(event))` runs the
  rules and, on a match, sends a templated message to an allow-listed webhook. Webhook URLs are **Cloudflare
  secrets** the owner sets (the repo is public, so a URL must never be in a manifest). A cron entry (one of the
  five) serves digests.
- First example plugins: ideas 3, 4, 5, 13, 14.
- Size: about 1.5 to 2 weeks. Gate to start: phase 1 has been used for at least two weeks and at least
  one person asked for something it cannot do.

### Phase 3: only if there is demand

- Plugin storage: a small key-value area per plugin and person (4 KB each) behind a narrow API, with
  rate limits (D1 free plan: 100,000 row writes per day shared with the app). Enables shared leaderboards.
- **Read-only event feed with a bot token** (`GET /api/feed?after=<id>`), issued by the admin, scoped to the
  privacy-filtered events of section 10. Anyone can then write a bot in **any language, Lua included**, on a
  machine of their own (laptop, the Orange Pi, a Pi on the shelf), with no Cloudflare CPU limit involved.
  This is the answer for "a bot reacting to bookings" that needs real code.
- **Lua as an optional language** for script-tier plugins: a lazy chunk with wasmoon (or fengari), the same
  host API, a stripped environment, a count-hook time limit. Decide on the evidence of one prototype
  (measure the CPU instantiate time, the kill behaviour and the download).
- QuickJS-wasm for handlers that must run inside the scene thread under a hard time and memory limit.
- Admin-pasted plugins without a PR. Only then does the runtime sandbox become the main control, so this is
  last.

Decision gates are in the open questions (section 12).

## 6. Plugin manifest format

One file, `plugins/<id>/plugin.json`. Strict JSON, no comments, size cap 4 KB, validated by schema.
`id` is lowercase letters, digits and dashes, equal to the folder name.

```json
{
  "$schema": "../plugin.schema.json",
  "id": "friday-confetti",
  "name": "Friday confetti",
  "version": "1.0.0",
  "apiVersion": 1,
  "author": "francesco",
  "description": "Confetti over the seat when somebody books a Friday.",
  "license": "CC0-1.0",
  "tier": "declarative",
  "scope": "viewer",
  "permissions": ["read:bookings", "scene:effects"],
  "settings": {
    "color": { "type": "color", "default": "gold", "label": "Confetti colour" }
  },
  "contributes": {
    "rules": [
      {
        "on": "booking.created",
        "where": { "weekday": 5 },
        "do": { "effect": "confetti", "at": "seat", "color": "$settings.color" }
      }
    ]
  }
}
```

Fields:

| Field | Meaning |
|---|---|
| `id`, `name`, `version`, `description`, `license`, `author` | Identity. `license` must be CC0-1.0 or MIT, like the repo. `author` is a handle that already appears in the repo, never an email. |
| `apiVersion` | The host API major this plugin targets. The host refuses unknown majors. |
| `tier` | `declarative` or `script` (phase 2). A script plugin has `"entry": "plugin.js"`. |
| `scope` | `viewer`: changes only what the person who enabled it sees. `office`: also changes what everybody sees (needs the owner to turn it on). |
| `permissions` | The only calls and data the plugin may use (section 8). |
| `settings` | Typed fields (`color`, `text` up to 80 chars, `choice`, `bool`, `date`) shown by the host as a form. Values live in `localStorage` (phase 1) or `plugin_prefs` (phase 2). |
| `contributes` | What the plugin adds: `theme`, `cards`, `props`, `effects`, `chips`, `screens`, `tv.tiles`, `tv.phrases`, `rules`, `webhooks` (names a secret slot, never a URL). |
| `budgets` | Optional lower limits; the host caps are the upper limits. |

Asset rules: files live under `plugins/<id>/assets/`, no remote URLs anywhere in the manifest, total size at
most 100 KB, one asset at most 24 KB, PNG/SVG/JSON/glb only, no photos of real people (same rule as
characters). The built output goes to `dist/plugins/<id>/<content-hash>/` with immutable caching, the same
"hashed folder" pattern `public/_headers` already documents.

## 7. API surface

Four parts. Everything is versioned by `apiVersion`. A declarative plugin uses the same names inside
`contributes`; a script plugin calls them through the host.

### 7.1 Events (what the plugin hears)

| Event | When | Payload |
|---|---|---|
| `booking.created`, `booking.cancelled`, `booking.moved` | a seat booking changed | `{ id, personId, name, date, seat, startHour, endHour, isGuest }` |
| `away.set`, `away.undone` | a fixed-seat owner freed or took back hours | `{ personId, name, date, startHour, endHour }` |
| `person.joined` | a character was added | `{ personId, name }` |
| `day.changed`, `hour.changed` | the shown day or the clock hour moved | `{ date, hour }` |
| `view.changed` | Room or Plan, theme change | `{ view }` |
| `whiteboard.saved` | the board changed | `{ at }` (no image) |
| `tick.minute` | once a minute while the page is visible | `{ at }` |

No events for admin actions, device pairing, logins or logouts.

### 7.2 Read-only data (frozen snapshots)

`me` (`id`, `name`, `fixedSeat`), `today`, `now`, `week` (bookings with names, away ranges, closed days:
the same data every member sees on the map), `people` (names and colours, no visitors), `seats` and
`anchors` (geometry names from `spec.ts`), `stats.me` (the person's own numbers only), `settings`
(this plugin's values), `theme` tokens. **Never**: tokens, cookies, device ids or hints, admin data, history
rows, other people's private stats, the whiteboard image.

### 7.3 UI slots

| Slot | Where | Content allowed |
|---|---|---|
| `you.card` | You tab | text blocks, key-value rows, a link, one small canvas (script tier, inside its frame) |
| `stats.card` | Stats tab | same |
| `corner` | its own page "My corner" | same, a bit larger |
| `chip` | next to a name | one emoji from a fixed set |
| `toast` | transient | a line of text, rate limited |
| `theme` | whole app | allow-listed CSS variables (colours, radius, font from a fixed list) |
| `tv.tile`, `tv.phrase` | display | text and a number, one tile at most each, redraw at most once a minute |

Text is always inserted as text (`textContent`), never as HTML, outside the plugin's own frame.

### 7.4 Scene hooks (room 3D)

Commands the host runs (the plugin never touches three.js objects). Each has a budget.

| Command | Limits |
|---|---|
| `scene.addProp(anchor, propId, { offset, scale })` | `propId` from the approved library only; at most 8 props and 600 triangles per plugin; 48 in the room |
| `scene.effect(name, { at })` | `name` from a fixed list (confetti, sparkle, balloons, snow); at most 1 running per plugin; respects reduced motion |
| `scene.setScreen(seat, kind)` | one of the six screen kinds; only your own seat unless `scope: office` |
| `scene.chip(personId, emoji)` | emoji from a fixed set |
| `scene.walker({ path, speed, model })` | one per plugin, anchors only, host-driven, ticks like the display's visitors (idle loop) |
| `scene.look(personId, { parts })` | only parts that exist in the library; checked by the same validator as saved looks |

There are **no per-frame callbacks**. Anything that moves does so through host-run animation primitives
(`bob`, `spin`, `path`), which ride the existing idle scheduler. This is the main performance rule for
the scene.

### 7.5 Not in the API (on purpose)

`fetch`, any write to bookings, away, looks of others or the whiteboard, cookies, `localStorage` of the app,
the DOM outside the slot, other plugins' data, timers faster than 1 s, clocks other than the host's.

## 8. Permissions model

A plugin lists what it needs; the host only offers those functions and only sends those data fields. The
list is shown in plain words in the Plugins page and checked in review.

| Level | Permissions | Who approves | Phase |
|---|---|---|---|
| Green: cosmetic and public room data | `read:bookings`, `read:people`, `theme`, `ui:card`, `ui:chip`, `scene:props`, `scene:effects`, `scene:screens`, `tv:tile`, `tv:phrase` | reviewer in the PR | 1 |
| Yellow: personal or stored | `read:stats.me`, `storage:own`, `scene:look` | owner, noted in the PR | 2 and 3 |
| Red: leaves the browser or acts | `webhook:<slot>` (server rule), `feed:read` (bot token) | owner, plus a secret the owner sets | 2 and 3 |
| Never | booking writes, `fetch`, cookies, admin data | not offered | no |

Enforcement is layered: the manifest (declared), the host (only granted data and calls exist), the frame
(no network, no storage, opaque origin), the CI lint (no `fetch`, `XMLHttpRequest`, `WebSocket`, `import`,
`eval`, `Function`, `document.cookie`, `parent`, `top`, `localStorage` strings in script files, as a fast
screen, not as the security), and the reviewer.

**Per-user vs office-wide**

- *Per device, per person (`scope: viewer`)*: it changes only the enabler's view. Phase 1 stores the
  choice in `localStorage`; phase 2 stores it per person on the server so it follows them from phone to laptop.
- *Office-wide (`scope: office`)*: it changes what **everyone** sees (a pet in the room, Santa hats, the
  display tile). It needs the owner's explicit switch: a line in `plugins/office.json` in phase 1, an admin
  toggle in phase 2. Anything that decorates a *person* for others (a hat on Taha) also needs that person's
  consent in the PR, same spirit as the consent rule for real names in the character spec.
- The `/tv2d` display uses office-wide plugins only, declarative contributions only, never script.

## 9. How a plugin is installed and reviewed

1. A colleague copies `plugins/_template/`, edits `plugin.json` (or asks a chat model with a prompt file in
   `docs/plugins/AI-PROMPT.md`, like the characters flow), and sees it in the dev page
   (`npm run plugin:dev`, phase 1 stretch).
2. They open a pull request. CI job "Plugins" runs `npm run plugins:check`: schema, size caps, permission
   names, no remote URLs, no secrets or emails (the existing audit script), asset format, and for script
   plugins the lint above plus a bundle size cap of 24 KB, no minification.
3. The owner reviews with a short checklist: does it do what the description says, are the permissions the
   least needed, is any text user-visible and fair to colleagues, is a person decorated with their consent,
   are there unexplained long strings or encoded blobs.
4. Merge. Auto deploy (W25) builds `dist/plugins/...` and the plugin index.
5. Colleagues turn it on at "Plugins" in the account menu. The list is a build-time JSON
   (`dist/plugins/index.json`, roughly 300 bytes per plugin), fetched only when that page opens.
6. Revoking: delete the folder and deploy, or flip the phase 2 admin kill switch (no deploy needed). Any
   user can add `?plugins=0` to turn all plugins off in that browser, which is also the safe-mode for
   debugging a plugin that breaks the page.

## 10. Events from the W24 history log

W24 is turning `events` into a full history. Plugins should consume it without becoming a second source
of truth.

**Mapping.** A *plugin event* is a privacy-filtered projection of an `events` row:

| `events.action` | Plugin event |
|---|---|
| `book` | `booking.created` |
| `cancel`, `cut` | `booking.cancelled` |
| `move` | `booking.moved` |
| `away` / `undo_away` | `away.set` / `away.undone` |
| `join` | `person.joined` |
| `whiteboard_save` | `whiteboard.saved` |
| `admin_*`, `link`, `logout`, `display_*`, `look_*`, `color`, any `quiet = 1` row | **not delivered** |

Delivered payloads carry `rowid` (a stable event id for deduplication), time, `personId`, the name at that
time (`person_name`), seat, date, hours and booking id. They never carry `actor`, `device`, `detail`, or
the admin origin. This is the same information the map shows.

**Three delivery paths, added in this order.**

1. *Browser, phase 1.* The app already refetches the week when `/api/version` moves. The host diffs the
   old and new week and emits events locally. No server change, and it works for the display too. Limitation:
   it sees only changes while a page is open, and cannot say who did it, which is fine for effects.
2. *Worker rules, phase 2.* One call after the event is recorded: `ctx.waitUntil(deliver(event))`. A tiny
   function matches the rules compiled from manifests (an array in the bundle, no database read) and posts a
   templated body to a webhook slot. W24 owns the event writer, so the integration is a **single exported
   hook** (`afterEvent(env, ctx, row)`) added once by W24, or by the plugin work after W24 merges.
   Budgets: at most 3 deliveries per event, a rule runs at most once per 10 seconds, a daily cap per
   plugin (say 200), fixed 3 s timeout on each outgoing call, no retry (the log still has the row; a digest
   can catch up). Failures are counted in memory and written as one `quiet = 1` `plugin_error` row at most
   once per hour, so the log shows a broken rule without flooding it. CPU is a few hundred
   microseconds per event, well under the 10 ms free limit, and the cost is only paid when a rule matches.
3. *Bot feed, phase 3.* `GET /api/feed?after=<rowid>&limit=100`, bearer token created in the admin page,
   returns the filtered projection above, ordered by `rowid`, cached by `after` for a few seconds, rate
   limited. A bot polls once a minute from anywhere. It uses `idx_events_at` and the rowid, so it is an
   index range scan, not a scan of the log. The token is shown once, stored hashed, revocable, and carries
   no write rights.

Digests and "morning" messages need a clock: the Worker may use at most five cron triggers on the free
plan, so the plugin host takes **one** (`*/15 * * * *`, matches each plugin's `schedule` list) and leaves four.

## 11. Speed budget

Owner rule: the room page must stay fast, plugins must not slow people who do not use them.

| Path | Plugin budget |
|---|---|
| Main bundle | +0 KB of plugin logic. At most a stub of about 1 KB gzip that reads the enabled list and schedules the lazy import. Measured and reported at implementation time. |
| Room chunk, `index.room.json`, roster pack | +0 bytes. Plugins use props already in the library. |
| `/api/me` (phase 2) | one short `plugins` array, tens of bytes. |
| New requests on the room path | 0 for people with no plugin enabled. For people with plugins: one request per enabled plugin, a hashed immutable file, cached forever. The plugin list page (`index.json`) is fetched only when that page opens. |
| Plugin host chunk | lazy, loaded on idle after first paint, only when something is enabled. Target under 12 KB gzip for phase 1. |
| Script frame (phase 2) | at most 3 frames per page, script at most 24 KB, heartbeat every 2 s, killed after 3 missed beats or 200 ms of continuous blocking; messages capped at 20 per second per plugin. |
| Scene | 8 props and 600 triangles per plugin, 48 in total; no per-frame callbacks; tick rate at most the idle scheduler's; phone low-power tiers skip decorative effects first. |
| Display | declarative only, at most one tile per plugin, redraw once a minute, no script. |
| Worker | rules in a build-time constant, matching under a millisecond, no database read, no eval. |

A gate keeps this honest: `check-bundle.mjs` (or a sibling) fails the build if any main or room chunk imports
the plugin host statically, and prints the gzip size of the stub and the host chunk. A Vitest test asserts that
the plugin code is absent from the first-paint request list when nothing is enabled.

## 12. Open questions for the owner

1. **Who may add plugins?** Options: only pull requests you merge, or also code pasted in the admin page.
   Recommendation: pull requests only for phases 1 and 2. Admin-pasted code only in phase 3, because then
   the sandbox is the only guard.
2. **Lua.** Do you want Lua at all, and for what? Recommendation: not in phases 1 and 2. Ask Francesco what he
   wants to build in Lua. If it is a bot, the phase 3 feed lets him write it in Lua on his own machine, with
   no limit from Cloudflare. If it is a widget in the app, a lazy Lua option can be added in phase 3 after one
   prototype measures the download, the kill behaviour and the cost.
3. **Is declarative first the right start?** It covers 11 of the 14 ideas, but a "real code" fan may be
   disappointed. Recommendation: yes. It is the fastest road to a first plugin, it costs the room nothing, and
   it fixes the vocabulary before a code tier exists.
4. **How much speed may plugins cost everyone?** Recommendation: at most a stub of about 1 KB gzip in the
   main bundle and a short `plugins` list in `/api/me`, and nothing else on the room path. Say no if you
   want exactly zero; then enabled plugins would come from `localStorage` only and never from the server.
5. **Do plugins change only my view or everyone's?** Recommendation: viewer-only by default;
   office-wide needs your switch and, if it decorates a person, that person's consent.
6. **Who can write them, and how?** We do not know if all colleagues use GitHub. Recommendation: allow a
   colleague to send the folder (or the chat transcript) to you, and you or a helper open the PR; ship
   `docs/plugins/AI-PROMPT.md` so a chat model can write the manifest.
7. **Notifications.** Which channel does the office use (Telegram, WhatsApp, Matrix, Slack, Discord, ntfy)?
   Recommendation: ntfy or whatever has a plain HTTPS webhook; you set the URL as a Cloudflare secret, never
   in the repo.
8. **The display.** May plugins add tiles and phrases to `/tv2d` on the Orange Pi? Recommendation: yes,
   declarative only, one tile per plugin, redraw once a minute, and the display thread signs off before
   the first one.
9. **Shared state (game scores, votes).** Needs plugin storage and D1 writes (free plan: 100,000 row
   writes per day, shared with the app). Recommendation: defer to phase 3 and cap it hard.
10. **Kill switch.** Is a redeploy of a minute or two enough to disable a bad plugin, or do you want the
    admin toggle at once? Recommendation: phase 1 uses delete and deploy plus `?plugins=0`; phase 2 adds the
    admin toggle.
11. **Licence and content.** Recommendation: same as the repo (MIT code, CC0 assets), no photos of real
    people, no text about a colleague that they have not agreed to.
12. **Phone.** Should plugin effects run on phones? Recommendation: UI slots yes; scene effects follow the
    existing reduced-motion and low-power rules and are the first thing the phone tier drops.

## 13. Sources

Cloudflare (read on 2026-12-14):

- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/): free plan 10 ms CPU per
  request, 128 MB memory, 50 subrequests, 5 cron triggers, 100,000 requests a day. The page says only the
  uncompressed bundle counts (64 MiB). An older page I also saw quoted 3 MB compressed for the free plan;
  both are far above anything planned here.
- [Workers web standards](https://developers.cloudflare.com/workers/runtime-apis/web-standards/): `eval()`,
  `new Function`, `WebAssembly.compile` and `WebAssembly.instantiate` from a buffer are not allowed.
- [Dynamic Workers (Worker Loader)](https://developers.cloudflare.com/workers/runtime-apis/bindings/worker-loader),
  [limits](https://developers.cloudflare.com/dynamic-workers/usage/limits/) and
  [pricing](https://developers.cloudflare.com/dynamic-workers/pricing): runs untrusted code in a sandboxed
  Worker, `globalOutbound: null` blocks the network, CPU caps per sandbox. Available on the Workers Paid plan
  only, per the pricing page.
- [D1 pricing and free limits](https://developers.cloudflare.com/d1/platform/pricing/): 5 million rows read
  and 100,000 rows written per day on the free plan.

Browser sandboxing:

- [MDN, HTMLIFrameElement.sandbox](https://developer.mozilla.org/en-US/docs/Web/API/HTMLIFrameElement/sandbox):
  without `allow-same-origin` the frame gets a unique origin; `allow-scripts` with `allow-same-origin` lets
  the frame remove its own sandbox.
- [MDN, CSP `sandbox` directive](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/sandbox):
  the same restrictions as a response header, so a frame page is sandboxed even when opened directly.
- [Mozilla bug 1073952 (CVE-2017-7788)](https://bugzilla.mozilla.org/show_bug.cgi?id=1073952): an old
  escape of a sandboxed `srcdoc` frame's CSP; the reason to serve the frame from a real path with its own
  header and to test it in the browsers the office uses, not rely on `srcdoc` inheritance.
- [How to build a plugin system on the web and also sleep well at night](https://www.figma.com/blog/how-we-built-the-figma-plugin-system/)
  (Figma): the iframe as the security boundary, and why plugin logic moved from a Realms-based sandbox to
  QuickJS compiled to WebAssembly. See also
  [How plugins run](https://developers.figma.com/docs/plugins/how-plugins-run).
- [quickjs-emscripten](https://github.com/justjake/quickjs-emscripten): memory limit, stack limit and an
  interrupt handler for time limits. I found no published audit.
- [TC39 ShadowRealm proposal](https://github.com/tc39/proposal-shadowrealm) and the
  [Igalia plenary summary, February 2025](https://blogs.igalia.com/compilers/2025/03/27/summary-of-the-february-2025-tc39-plenary/):
  stage 2.7 at that time; I found no sign of browser shipping.

Lua and WebAssembly:

- [wasmoon](https://github.com/ceifa/wasmoon): Lua 5.4 in WebAssembly; the README compares it to fengari
  (about 130 KB against 69 KB gzip, and a 15 ms against 390 ms heap sort benchmark). Last push I saw:
  February 2025.
- [Luau sandboxing guide](https://luau.org/sandbox) and the
  [lua-users sandbox page](https://lua-users.org/wiki/SandBoxes): the safety comes from the environment you
  hand the script; remove `os`, `io`, `debug`, per-script environments, external termination.
- [Component Model and jco](https://bytecodealliance.org/articles/the-road-to-component-model-1-0) and the
  [jco README](https://github.com/bytecodealliance/jco): browser support experimental; native component support
  in browsers not yet.

What I did not verify (so a prototype should measure it before a decision): the gzip size and CPU instantiate
time of QuickJS-wasm and wasmoon on the free Workers plan, wasmoon's instruction-count kill, the exact
behaviour of `connect-src 'none'` in Firefox and Safari for a `sandbox` frame served with its own header,
and the current gzip size of the main bundle.
