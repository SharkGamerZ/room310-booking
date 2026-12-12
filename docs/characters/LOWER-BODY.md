# Bottoms and shoes (stream W15, tasks N7 and N8, round 1212)

Authoring guide for the lower body: [PARTS-SDK.md](PARTS-SDK.md). Helpers: `scripts/characters/lib/lowerkit.py`.
Review renders: `node scripts/characters/render-lower-audit.mjs --out <dir>` then
`node scripts/characters/lower-audit-sheet.mjs --out <dir>` (a seated figure on the real chair boxes, standing, four
directions, room size and close-up, combos with a jacket, a cap, beard and glasses, and a backpack).

## N7 bottoms (12 parts, category `bottom`)

| id | what it is | seated | standing |
|---|---|---|---|
| `jeans-slim` | narrow dark denim, pale turned-up hem | thigh and shin inset 1 to 2 cm | slit between the legs, taper to the ankle |
| `jeans-baggy` | wide light denim, dark hem pooling over the shoe | legs 3 cm wider on the outside | wide flared leg, only the toe shows |
| `chinos` | sand trousers, light rolled cuff, bare ankle (skin channel) | cropped at 21 cm | cropped at 13 cm |
| `shorts-bermuda` | knee length, wide leg, hem band | shorts to the knee, skin shin | hem at 21 cm |
| `shorts-sport` | blue flared shorts, white waistband and hem | mid thigh | mid thigh |
| `joggers` | grey, roomy thigh, puff above a pale ribbed cuff | puff over the shin | puff over the shoe |
| `leggings` | black, narrowest legs, wide pink waistband and outer stripe | tight | tight |
| `skirt-mini` | A-line to mid thigh, light trim | lap past the chair cushion, wider front hem | flared solid, 14 cm long |
| `skirt-midi` | bell to 16 cm above the floor | lap, front panel past the knees | 4-ring bell |
| `skirt-pleated` | twelve wedge slabs alternating two colours, every other one pulled in at the hem | five alternating strips | pleat ring |
| `dress-short` | one-piece, elbow sleeves, sash, flared skirt | as the mini skirt | flared solid |
| `dress-long` | one-piece, long sleeves, sash, bell to the ankle | lap into a solid block over the shins | 4-ring bell to 9.5 cm |

Things the next author must know:

- **The chair hides the lap.** The cushion is 51 cm high, 46 cm wide and ends 22 cm in front of the hip plane
  (`chair_red` in `scripts/room3d/habbo/export.py`). A seated garment is only seen beyond y = 22 and in the
  1 cm above the cushion, so the skirts reach to y = 26 to 34 and rise to z = 52.2. The thighs of trousers
  are mostly inside the cushion by design (the legacy trousers do the same).
- **Skirts and dresses sit on the `legs` node**, not on `torso`, because the torso band check (0.4 to 1.0 cm
  outside the body) would reject a flare. Standing they are `lowerkit.loft` solids (rounded-rectangle rings,
  closed with caps, so no inside shows); the waist ring ends inside the bodice (a 0.3 cm step, no coplanar
  faces) so there is no z-fight with a tee above.
- **One-piece dresses** are `bottom` parts with `occupies: ['top']`: they own the bodice (torso node, 0.7 cm
  outside the body), both arms (`lowerkit.dress_arms`, plain boxes) and the legs. The bottom budget is 300
  triangles, so every box without need of a bevel is `r=0`.
- **Skin channels** (`family: skin`) always take `body.skin`. Parts that show legs have a `skin` channel.
- `pleats()` alternates two channel groups. A one-colour pleat would read as a plain bell at room size.

## N8 shoes (10 parts, category `shoes`)

Helpers: `lowerkit.foot(ctx)` (the foot frame of `sneakers-low`), `foot_x` (x range of one foot), `wedge` (a slab
whose bottom and top slope along the foot).

| id | what it is | room-size cue |
|---|---|---|
| `sneakers-high` | navy high-top, pale toe cap, shaft to 19 cm | colour, shaft under shorts and skirts |
| `runners` | orange runner on a wedge sole (3.4 cm heel, 1.4 cm toe), dark side stripe and heel tab | bright colour, long low shape |
| `boots-chelsea` | brown leather ankle boot, shaft to 17 cm, dark elastic panel | tall brown block |
| `loafers` | burgundy slip-on, gold penny strap, small heel | dark red |
| `sandals` | beige sole, three brown straps, bare skin foot (skin channel) | skin-coloured foot |
| `slides` | thick white sole, one wide dark strap, bare toes and heel | white sole, dark band |
| `heels` | red pump sloping from ankle to toe on a dark block heel, 6 cm lift | slanted red slab on dark pegs |
| `flats` | pink ballet flat, toe box only, bow, bare instep | low pink, skin instep |
| `clogs` | blue leather toe box on a 4.6 cm wooden sole, bare heel | thickest sole of all |
| `sneakers-chunky` | white trainer on a stacked sole with a blue midsole and toe cap, 1.2 cm wider, 3 cm longer | biggest foot |

- **Open shoes need an ankle.** The bottom's shin ends at z = 10 (seated) or 7 (standing). A shoe lower than that
  (sandals, slides, flats, clogs, heels) adds a skin ankle column between its foot and the trousers, or the leg
  would float above the foot. Under trousers the column is hidden.
- **Tall shafts** (`sneakers-high`, `boots-chelsea`) are sized to sit just inside the 14 cm legs of the straight
  trousers (shaft inset 0.45 cm) and just outside the bare legs of the shorts, skirts and dresses of N7 (inset
  0.9 cm). The narrow trousers of N7 (`jeans-slim`, `leggings`, `joggers`) were widened at the shin to the same
  width, so the shaft pokes through them by under 0.5 cm at most. A trouser part that is narrower than 12.2 cm at
  the shin will show the shaft.
- **Heels** cannot tilt the leg: the ankle stays where the legs end, so the pump is a wedge from the ankle line
  down to the toe and the heel is a block under the rear.
- Shoe budget is 200 triangles, so every box that does not need a bevel is plain.
