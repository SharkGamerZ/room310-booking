# The first part of every category (task T4a)

Status: built in T4a. Authoring guide: [PARTS-SDK.md](PARTS-SDK.md). Runtime: [ASSEMBLER.md](ASSEMBLER.md). Demo
characters: `characters/_wip/demo.json` (every slot, jacket on) and `demo-summer.json` (no jacket, scarf or cap, so
the tattoos, watch and bracelet show). Render them with the dev page:
`/room3d-character.html?look=<json>&px=3&tile=300x540` (see ASSEMBLER.md).

## The parts

| id | category, slot | tris seated / standing | what it shows |
|---|---|---|---|
| `short-messy` | hair, `hair` | 540 / 540 | shell round the ears and the nape, `hair-crown` (only the bandana hides it now), `hair-fringe` |
| `beard-trim` | beard, `beard`, option `length` short, medium, long | 216 / 216 | jaw shell with a mouth window, sideburns, `beard-chin` pad that hangs lower with the length |
| `moustache-classic` | moustache | 84 / 84 | centre pad and two wings; the painter adds the dark stripe on the face |
| `cap-baseball` | hat, `conflicts` (tall hair) | 176 / 176 | crown, brim, button |
| `sweatband` | headband, `hides: hair-fringe` | 172 / 172 | closed band that follows the rounded head, knot at the back |
| `glasses-round` | eyewear | 248 / 248 | `glasses_wire_mesh` spec, six lines of code |
| `stud-pair` | earring, `ear-l` (also takes `ear-r`) | 56 / 56 | one stud per ear |
| `nose-stud`, `brow-bar`, `lip-ring` | piercing, `nose`, `brow-piercing`, `lip-piercing` | 28 each | small boxes at the anchors |
| `scarf-wrap` | neck, `neck-a`, `hides: beard-chin` | 100 / 100 | deep wrap on the shoulders, end with two stripes |
| `chain-pendant`, `lanyard` | neck, `neck-b` | 64 / 64 | straps and a pendant or a badge, 2.4 cm in front of the chest |
| `jacket-open` | outer | 332 / 308 | torso shell with a front gap, long sleeves, hem and cuffs |
| `jeans-straight` | bottom | 232 / 144 | thighs, shins, standing legs, light hem |
| `watch`, `bracelet-bead` | wrist, `wrist-l`, `wrist-r` | 72 / 72 and 68 / 72 | band and dial or bead, on the arm nodes, seated and hanging |
| `backpack` | bag, `back`, `seated: floor` | 112 / 160 | on the floor beside the chair when seated, on the back with two straps when standing |
| `belt-plain` | belt, `waist` | 76 / 76 | band 2.4 cm out, buckle |
| `badge-round` | pin, `chest` | 56 / 56 | enamel pin on the left chest |
| `forearm-bands` | tattoo, option `side` left, right | 12 / 12 | skin sleeve of the bare forearm that carries the painted picture |

All sit well under the category budgets (hair 700, beard 450, top 700, outer 600, bottom 300, shoes 200, eyewear 300,
hat 300, small accessory 120, bag 250; headband 200, moustache 200, tattoo 60).

## What the next tasks must know

- **Corner bevels must be concentric with the head's own.** The head box has radius 9.5 head units on the vertical
  edges and 8.5 on the top, `seg=2`. A shell around it uses `rv = 9.5 u + offset`, `rt = 8.5 u + offset` (offset in
  cm, `u = ctx.shh`) with `seg=2`; a smaller or `seg=1` bevel lets bare skin show at the corners as pink diamonds.
- **A bevel radius must stay under half the shorter box side** or Blender collapses the face to zero width and the
  writer sees triangles with a repeated corner. `glbwriter.py` now drops such collapsed triangles (meshopt cannot
  round-trip them), but the shape is still wrong, so keep radii inside the box.
- **Closed bands** (headband, belt, scarf): `lib/bands.py: rrect_band(part, key, M, group, a, b, r, z0, z1, lip, n)`.
  `lip=0` is the cheapest wall (2 triangles per point). Bands follow the rounded head or torso section, not a flat ring.
- **Offsets from the body**: head shells 1.4 to 2.1 cm outside the skull; tee 0 to 1 cm; jacket shell 1.7 cm and
  sleeves 1.5 cm outside the tee arms; belt, scarf and straps 2.4 to 2.6 cm (outside the 2.2 cm jacket band);
  chain, lanyard and pin 2.3 to 2.4 cm in front of the chest. Neck items sit in front of the jacket on purpose.
- **Tags that hide**: `hair-crown` (bandana), `hair-fringe` (sweatband, bandana), `beard-chin` (scarf). Any hair part should tag its
  top `hair-crown` and its fringe `hair-fringe`; any long beard its hanging part `beard-chin`.
- **Hair under hats (round 1212, W20).** Hats do not hide the hair crown: a hat that did left a strip of nape hair under a bald
  looking dome. The hair dome stands about 2 cm (up to 3.4 cm with puff) off the skull, so a hat shell is built 4.4 cm off
  it with boxy corners (`head_box(..., extra=-3.5)`) and the hair sits inside. Hair that is still too tall or too wide is
  listed in the hat's `conflicts` from `lib/hairfit.py` (ids and `tag:` entries, so a new hair with the tag `bun`, `spiky`,
  `crest`, `tall` or `puffs` is blocked without touching the hats). Each closed hat has its own list (W20c): they all block the
  `undercut`, the top hat and the cowboy hat (crowns 4 cm and 3 cm higher) take the ponytail knot and the liberty spikes, the beret
  blocks `crew`, the beanie shell is 3 cm off the skull. A headwear part stays within 16 cm of the head top. The editor swaps a conflicting worn part out and says so,
  the randomizer never pairs them, `validateLook` reports `conflict` on a saved look, and the room still renders it.
  A new hair or hat: run `node scripts/characters/render-hair-hat-grid.mjs` and `hair-hat-sheets.py` and look at the cells.
- **Bands over bald and thick hair (W21).** A part has one fixed shape for every hair, and hair is 0 cm (bald), 0.6 cm (buzz) to
  6 cm (long, wavy) off the skull. A thin wire 5 cm off the skull floated over the bald head and a wire hugging the skull
  vanished in the hair. The headphone and cat ear bands are therefore deep strips (1 to 5.8 cm off the skull): they touch a
  bald head and still show their top over the hair. The flower ring follows the head 2 cm off over the brows and 3.6 cm at
  the back. Hair over 5 cm still covers the thin ring behind (the flowers stay). The party cone is an upright 4 band
  cone (cone, stripe, cone, stripe), 18 cm wide at the base and 13 cm tall, with a pom to 15.6 cm.
- **The head hides the neck.** The visible neck is 2.5 cm and the head overhangs it, so anything round the neck (a
  scarf, a collar) must reach 10 cm down the chest to show from the room camera.
- **Bags use the `legs` node.** It is the only rig node with separate seated and standing variants that neither
  breathes nor turns, so `legs@seated` puts the bag on the floor and `legs@stand` puts it on the back. `seated: floor`
  in META is the matching hint for the editor. Cost: the standing legs scale with the leg length, so a tall person
  carries a proportionally taller bag.
- **Tattoos are parts with geometry.** A tattoo part is a skin-coloured sleeve of the bare forearm (0.15 cm out) with UVs
  into `extras.tattoo-l` or `extras.tattoo-r`; the picture is a painter in `paint.ts` (`TATTOOS`, keyed by the part id).
  The assembler maps `tattoos[].side` to the part's `side` option and the loader asks for the `.stand.glb` of the
  `tattoo` category. A new tattoo is one part file (copy `forearm-bands.py`) plus one painter. It needs a bare forearm:
  under a long sleeve (the jacket) it is hidden, so the demo has a second file without the jacket.
- **Option variants** work end to end (`beard-trim`, `forearm-bands`): `check_parts.py` now accepts `#name=value` in node
  names (its regex rejected them) and the tri count of a pose includes the `tag:` sub-meshes.
- **Hair at room size**: a 12 to 14 cm tall dark shell at the sides reads as a plate beside the face. Keep the side
  shell above the ears (z 0.54 of the head) and let the nape reach lower (z 0.36) in a separate box.
- `characters/_wip/` holds demo files only. They are valid repo characters (`validateLook` with `source: 'repo'`) but
  C1's roster build and CI must not treat the folder as a set.
- **Heads, faces and bodies** (task T5) are described in [FACE-AND-BODY.md](FACE-AND-BODY.md): the three head parts
  (`standard`, `soft`, `square`, chosen by `body.head`, not worn), the painted face vocabulary and the 13 legacy faces, and the
  body presets.

## Beard ribbons (task N4b)

`stubble`, `chin-strap`, `mutton-chops` and `long-full` lie on the head through `scripts/characters/lib/ribbon.py`:
a ribbon is a thin skin described by columns along the head outline (`u`, cm from the middle of the face: 0 front
centre, 9.3 start of the corner, 27.4 end of the corner, 34.8 the side) and a bottom and top height per column.
`jaw_inset()` is the head's own jaw bevel (the same two-segment arc), so a ribbon with `fill=0` hugs the skin with no
gap; `fill(u)` swells the lower part toward a vertical front (full beard); `snap=True` cuts the rows where the
bevel bends. Edges end in a chamfer back into the head (`off` 0), so the pixel pass draws no step line. `dots()` lays
small square patches on the same surface (the stubble stipple). Keep the file small: share vertices (done), use
columns every 2 to 3 cm, one row per flat wall. `stubble` uses a second channel `shade` (family skin) with the new
`:s1` tone (FORMAT.md section 3.2).

## Hair, beard and moustache audit (stream W3, 2026-12-11)

Owner: "some hairstyles are broken or really ugly". Every hair, beard and moustache part was rendered on a neutral body
(4 directions, room size and close-up, four colours, under cap, bandana and sweatband) with
`node scripts/characters/render-hair-audit.mjs --out <dir>`, then judged. Sheets: `scripts/characters/hair-audit-sheets.py`
and `hair-audit-closeups.py`; the before/after report: `hair-audit-report.py`. The dev page is
`scripts/room3d/habbo/hair-audit.html`.

- **New parts**: hair `afro`, `spiky`, `bob`, `long-sleek`, `pigtails`, `twin-buns`, `caesar`; moustache `fu-manchu`.
- **Reworked**: `short-messy`, `slick-back`, `swept-back-receding`, `undercut`, `beard-trim`, `circle`, `goatee`,
  `soul-patch`, `stubble`, and all moustaches (`walrus`, `handlebar`, `chevron`, `pencil`, `moustache-classic`).
- **Fixed**: `buzz`, `crew`, `mohawk`, `side-part`, `quiff`, `pompadour`, `chin-strap`.
- **Deprecated** (`deprecated=True`, hidden from editor and randomizer, still render): `long-straight` (no crown: bald on
  top; only Marco wears it, with a bandana) and `short-crop` (look-alike of `crop-fade`).
- **Left alone on purpose**: every part the 13 room310 people wear (`crop-fade`, `short-round`, `curls-*`, `ponytail-low`
  and so on), `anchor`, `mutton-chops`, `van-dyke`, `long-full`. Known weak spots there: `ponytail-low` has a thin tail and
  white streaks, `short-round` is helmet-like, the curls are noisy at room size. Changing them would change a person.
- **Veil tones** `:v1` and `:v2` (FORMAT.md section 3.2): a skin-family `shade` channel that follows the hair or beard
  colour. Used by `stubble`, `buzz`, `mohawk`, `undercut`, `caesar`.
- **Hat rules**: the front lock of `crew`, `pompadour`, `quiff`, `side-part`, `undercut` and `caesar` is tagged
  `hair-crown`, so a cap hides it (before, the `hair-fringe` lock poked through the cap). A hair crown also z-fought under
  the bandana, so `bandana-tied` now has `hides: [hair-crown, hair-fringe]`. `short-messy` keeps small `hair-fringe` locks
  (the parts-library test relies on it).
- **New helpers**: `lib/beardkit.py` (`patch`, a beard patch on the face surface), `lib/hairlong.py` (`curtain`, a flared
  hair skin for bob and long-sleek). No change to `sdk.py` or `hairshell.py`, so untouched parts keep their hash.
- Moustaches are still small at room size by nature; they now differ by shape and length.

## Hair B (stream W12, round 1212, plan task N2)

- **New parts**: `curly-long`, `wavy-medium`, `pixie`, `long-straight-centre`, `shag`, `mullet`. `afro` and `bob` came
  from W3/W8 and were not duplicated. No look wears the new parts. Test looks: `characters/_wip/hair-<id>.json`.
- **New helper**: `lib/hairwave.py` (`wavy_curtain`, a `strand_curtain` whose sheet waves in and out along its height).
- **No bald stripe under a hat**: a curtain that starts at the hairline leaves skin between the cap and the hair once
  the cap hides the crown. Start the curtain high (0.82 of the head) with a gap 0.8 cm smaller than the crown dome,
  so it hides inside the dome without a hat and fills the gap under one (`mullet`, `shag`, `wavy-medium`,
  `long-straight-centre`; `curly-long` adds a plain band inside its cloud).
- **Fringes over the middle of the forehead do not show**: the painted face decal is drawn over hair in front of it.
  Locks at the temples (|azimuth| over about 20 degrees) do show (`pixie`).
- **Library median**: the check keeps the median non-legacy seated glb at 12 KB; hair runs 12 to 25 KB, so every new
  long style pushes it up. With these six it is 12036 bytes (`pixie` slimmed to 11.7 KB to stay under).

## Hair C (stream W13, round 1212, task N3)

- **New parts**: hair `top-knot`, `high-ponytail`, `dreadlocks`, `curtains`.
- **Second commit, waiting on the median rule**: `braids` (two plaits behind the ears, two-tone lumps, ties) and
  `fringe-bob` (blunt bob with a heavy straight fringe; close to W3's `bob`, the owner may drop it).
- **Reworked**: `twin-buns` (no look wears it). Its back read as a box: the cap is now a round `bowl`, a scalp-coloured
  parting runs from the brow to the nape, and the buns are bigger, wider and set back. Tag `space-buns` added.
- **Not added, already covered**: `pigtails` (W3), `space-buns` (= `twin-buns`), `man-bun` (= `swept-back-bun`, Saverio's
  back bun; a second id would be a look-alike).
- **New helper** `lib/hairc.py` (a new module, so no existing part's source hash changes):
  - `Bowl` / `bowl`: a round cap (superellipse in plan, domed profile) that measures the skull along every ray and keeps
    `clear` cm of hair outside it, so the round outline never cuts into the box head's corners. `Bowl.point` and
    `Bowl.height` let tails, buns and partings sit on the cap.
  - `part_line`: a parting strip from the front hairline over the pole and down the back. Use the skin-family channel
    `shade` with tone `v1` (on top) or `s1` (also readable down the back).
  - `rope` (tapering tube: locks, tails, front wings), `plait` (a braid of lumps leaning left and right in two tones),
    `fringe` (blunt front fringe), `lobes` and `add` (bulge helpers).
- **Lessons**: a hair part the same colour as the cap melts into it (the pixel pass draws no outline between hair
  materials), so a tail or a lock must stand 8 to 15 cm off the head to read. Pieces over the crown must stay within
  16 cm of the head top (`check_parts.py` headwear band): the top knot is wide rather than tall.
- **Library median**: each new hair glb is 20 to 26 KB. With more than four new hair parts above the median, the
  `median part <= 12288 bytes` rule of `check_parts.py` fails (six new parts give 12900). See the W13 report.

## Tops and outer layers (stream W14, round 1212, tasks N5 and N6)

New parts, all built on the reference body and checked on the broad and curvy builds, with a cap, a beard, glasses, a
lanyard and a scarf (the neck slots sit in front of every new outer layer):

- **Tops** (`top`): `tee-v`, `tee-oversized` (boxy, drops at the shoulder, ends 3 cm below the hip), `tank` (bare
  shoulders: a skin torso block under the shell shows through armholes and the scoop), `henley`, `breton-stripes`
  (pattern `stripes-h`, three-quarter sleeves, navy by painter default), `polo-stripe`, `shirt-oxford` (rolled sleeves),
  `shirt-hawaii` (painted floral print), `crop` (bare midriff), `sweater-cable` (painted cable knit).
- **Outer** (`outer`): `hoodie-zip` (hood bunched behind the neck), `cardigan`, `jacket-leather`, `jacket-denim`,
  `bomber`, `puffer-vest` (four stacked quilted bands, no sleeves), `labcoat`, `windbreaker`.
- **Skipped on purpose**: `tee-long` already exists (legacy); `sweater-turtle`, `blazer-slim`, `overshirt` and `parka`
  were built and dropped (the turtleneck roll hides under the head, the other three look like parts that already ship;
  the library cap of 3.2 MB also left no room). Their sources are kept outside the repo in the W14 screenshot folder.

How they work (helpers in `scripts/characters/lib/topkit.py`, no change to `sdk.py`):

- `shell()` and `arms()` build a top: shell 0.5 to 0.9 cm outside the body (`tee-oversized` 1.3, the top band stops at
  1.6) and sleeves of four reaches (`none`, `short`/`elbow`, `three-quarter`, `long`) with optional cuff band, rolled
  cuff and stripe mapping. `outer_shell()` and `outer_arms()` build an outer layer: shell 1.4 to 2.0 cm, sleeves 1.5 cm
  outside the arms, no hands (the top's hands come out of the cuffs), the same geometry as `jacket-open`.
- A hood cannot live in the torso node (the band check allows 2.2 cm of depth), so `hood_back()` puts it in the `head`
  node, under the back of the skull.
- Painters (`src/lib/characters/paint/tops.ts`, registered by one import and one spread line in `paint.ts`):
  `breton-stripes` (default navy for pattern colour `b`), `polo-stripe` (chest stripe from channel `stripe`),
  `shirt-hawaii` (blossoms, hearts and leaves from channels `flower`, `heart`, `leaf`), `sweater-cable`.
  Stripes are texels of the atlas `stripes-h` pattern; the sleeves wrap the sleeve cell along the arm (`uv_along`) so the
  rings go round the arm.
- Part sizes run 11 to 20 KB per pose pair; the library is at 3.18 MB of the 3.2 MB cap.

## Fun parts (stream W16, round 1212, tasks N9 to N11)

- **New parts, 34**:
  - eyewear `fun-visor-shades`, `fun-heart-shades`, `fun-shades-big`
  - hat `fun-beanie`, `fun-bucket-hat`, `fun-beret`, `fun-top-hat`, `fun-cowboy-hat`, `fun-party-hat`, `fun-crown`
  - headband `fun-cat-ears`, `fun-headphones`, `fun-flower-crown`
  - earring `fun-hoops-big`; neck `fun-bow-tie`, `fun-chain-chunky`, `fun-ruff-collar`; wrist `fun-bangles`
  - bag `fun-backpack-bear`, `fun-messenger`
  - hair `fun-rainbow-split`, `fun-spiky-anime`, `fun-clown-puff`, `fun-bun-bows`, `fun-liberty-spikes`, `fun-beehive`,
    `fun-side-shave`, `fun-topknot-sticks`
  - top `fun-hawaiian-shirt`, `fun-space-suit`; outer `fun-sequin-jacket`, `fun-cape`, `fun-poncho`, `fun-kimono-robe`
- **Ids**: every one starts with `fun-`, so they never clash with the ordinary tops and outer of W14.
- **Not added**: monocle (a 3 cm ring is sub-pixel), neckerchief, wristband, fanny pack and star brooch (too close to
  existing parts or too small to read). Unsure and shipped: `fun-party-hat`, `fun-ruff-collar`, `fun-beehive`,
  `fun-side-shave`, `fun-topknot-sticks`, `fun-hawaiian-shirt`, `fun-kimono-robe` (the review sheet says why).
- **New helper** `lib/funkit.py` (a new module): `Face` (eye and face positions), outlines (`rrect`, `ellipse`, `heart`,
  `star`, `grow`), `plate`, `wire` (a 4-sided tube along a path), `ring`, `cone`, `temples`, `head_box` (a concentric
  rounded box over the skull), `brim`, `head_arc` (a path over the head from ear to ear), `half_dome`, `strand_range`,
  `spike` (a tapering rope) and `sheet_ring` (a flat, double-sided ring: a ruff or a frill at 4 triangles a station).
  Any edit of it makes every part that imports it stale for `check_parts.py`: rebuild all `fun-` parts after it.
- **Lessons**:
  - At the room scale (about 0.28 px/cm) anything under 4 cm is sub-pixel. A part has to be big, bright and a different
    colour from what it sits on: cat ears are cream with pink tips because flat dark prisms vanish against hair, the
    ruff has a pink frill because a cream one melts into a grey tee, the hawaiian flowers are 7 cm squares.
  - The 16 cm headwear limit is measured from the head top, not from the hair. A party hat has to lean (a rotated matrix,
    as in `fun-beret`) to stay under it and still look like a cone; a hat sunk into messy hair loses its lower third.
  - The tri budget bites on neck (120) and wrist (120): use boxes, not rounded boxes, for bangles; a closed `tube` of
    two-point rings fails (duplicate faces), so `sheet_ring` builds both sides with `mesh`.
  - Torso-node parts must stay inside the layer bands of `check_parts.py` (outer 2.2 cm off the block, top 1 cm):
    clasps, bows and shoulder pads have to be flat. Wide shapes (`fun-cape`, `fun-poncho`) live on the `legs` node.
  - Wear in a look is keyed by slot (`neck-a`, `ear-l`, `wrist-r`, `back`, `waist`), not by category.
- **Review sheet**: `scripts/characters/render-fun-audit.mjs` renders every part through the real pixel pass (room size
  seated and standing in four directions, head or body close-ups, three colour sets, broad and curvy bodies, combos with
  cap, beard, glasses, jacket, backpack and other hair); `scripts/characters/fun-audit-sheet.mjs` with
  `scripts/characters/fun-audit-notes.json` writes `sheet.html`. In a git worktree, the Blender lock file is the one of
  the main checkout (`scan/.blender.lock`), because the worktree has no `scan/`.
- **Size**: the library total is about 3.15 MB before W14 adds its tops and outer; the 3.2 MB cap leaves little room.

## Room page index

The room page does not read the full library index. `pack.mjs` also writes `parts/index.room.json`, the same
`version`/`baseTris`/`parts` shape as `index.slim.json` but only the entries of the parts in the packs (the parts the
built-in looks wear), and `--check` reports it when stale. The room callers pass `indexFile: 'index.room.json'` to
`createPartLibrary`; when a saved look wears another part, the loader fetches the full `index.slim.json` once, merges
it, and carries on. The editor and the art tools keep the full index.
