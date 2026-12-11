# Migration pixel-diff waivers

`node scripts/characters/pixel-diff.mjs --all` stays green for a panel that misses its threshold only when the
panel is listed here with a reason and the owner's tick.

Format, one panel per line, id as printed by the tool (`<seated|standing>/<key>/<panel>`), a trailing `*` matches
a prefix:

    - seated/chiara/room-45: curvy body fit costs two sleeve pixels, accepted [x]
    - standing/desensi/*: 1.98 m height rounding on the shoulder row [ ]

Rules:

- A line counts only when it contains `[x]`. `[ ]` means proposed, not accepted by the owner: the gate still fails.
- Give the reason in plain words: what differs and why it is acceptable.
- Waive the smallest set of panels that works. Prefer fixing the part.
- Thresholds are in `scripts/characters/pixel-diff.mjs` (spec section 7.3): room panels diff ratio at most
  0.8 % and largest cluster at most 12 px; sheet panels diff ratio at most 2.5 % and silhouette IoU at least 0.985.

## Waivers

M12 (2026-12-10) ran the whole gate: 363 panels (13 people, seated, standing, mug, point, four room azimuths and the sheet close-ups).
Before M12: 337 pass, 26 fail (Lorenzo 3, Marco 2, Chiara 12, Ciz 1, De Sensi 7 plus one sheet panel, Taha 1).
After M12: 360 pass, 3 fail, all three proposed below. Every sheet panel passes (worst ratio 0.51 %, lowest IoU 0.997).
Run it with `npm run characters:diff` (exit 1 while a panel fails and is not ticked).
Strips (legacy | new | diff) of the three panels were reviewed by the owner during the migration.

- standing/lorenzo-mug/room-135: one art-pixel column on the left (inked) arm at the sleeve hem, 16 px cluster against 12, 0.21 % diff (limit 0.8 %). The new `arm-l@mug` swept tube and the ink shell over it equal the legacy arm to 1e-5 cm with the same UVs, and the shell width (0.03 or 0.06 cm) does not change the panel, so it is an outline or tie pixel, not geometry. The other ten Lorenzo mug panels pass, accepted by the owner 2026-12-10 [x]
- standing/desensi/room-45: the pale crown shine, 16 px cluster against 12, 0.32 % diff. The legacy `habbo-skin-shine` stamp renders its own pale colour (`fae9d8`); a part cannot name that material because the `skin` channel always takes the body skin, so the stamp renders as plain lit skin (`f1ccb1`) on four art pixels. Fix would be a skin-family channel with its own colour (a schema and assembler change), not a part change, accepted by the owner 2026-12-10 [x]
- standing/ciz/room-315: the navy back block of the colourblock shirt shifts by one art pixel (6 art pixels, 24 px cluster against 12, 0.30 % diff). Arms and legs equal the legacy glb to 1e-5 cm, the torso box and colours are the legacy ones, and neither the assembled reference scale, the baked 1.88 m fit nor a baked Ciz head changes the panel, so it is a texel or depth tie on the torso back, not a size fit. Cannot be fixed inside the shirt part, accepted by the owner 2026-12-10 [x]
