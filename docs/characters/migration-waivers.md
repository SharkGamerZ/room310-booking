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
Before M12: 337 pass, 26 fail (Lorenzo 3, Marco 2, Chiara 12, Francesco 1, De Sensi 7 plus one sheet panel, Taha 1).
After M12: 360 pass, 3 fail, all three proposed below. Every sheet panel passes (worst ratio 0.51 %, lowest IoU 0.997).
Run it with `npm run characters:diff` (exit 1 while a panel fails and is not ticked).
Strips (legacy | new | diff) of the three panels were reviewed by the owner during the migration.

- standing/lorenzo-mug/room-135: one art-pixel column on the left (inked) arm at the sleeve hem, 16 px cluster against 12, 0.21 % diff (limit 0.8 %). The new `arm-l@mug` swept tube and the ink shell over it equal the legacy arm to 1e-5 cm with the same UVs, and the shell width (0.03 or 0.06 cm) does not change the panel, so it is an outline or tie pixel, not geometry. The other ten Lorenzo mug panels pass, accepted by the owner 2026-12-10 [x]
- standing/desensi/room-45: the pale crown shine, 16 px cluster against 12, 0.32 % diff. The legacy `habbo-skin-shine` stamp renders its own pale colour (`fae9d8`); a part cannot name that material because the `skin` channel always takes the body skin, so the stamp renders as plain lit skin (`f1ccb1`) on four art pixels. Fix would be a skin-family channel with its own colour (a schema and assembler change), not a part change, accepted by the owner 2026-12-10 [x]
- standing/francesco/room-315: the navy back block of the colourblock shirt shifts by one art pixel (6 art pixels, 24 px cluster against 12, 0.30 % diff). Arms and legs equal the legacy glb to 1e-5 cm, the torso box and colours are the legacy ones, and neither the assembled reference scale, the baked 1.88 m fit nor a baked Francesco head changes the panel, so it is a texel or depth tie on the torso back, not a size fit. Cannot be fixed inside the shirt part, accepted by the owner 2026-12-10 [x]

Round 1211b W8 (2026-12-11), accepted by the owner 2026-12-11 after design-shots/round-1211b/W8/review.html: 120 panels.
Two causes only: (1) the face decal now takes the head-skin tone rule in the pixel pass, so every room-315 panel loses the
darker face rectangle the legacy baseline still has; (2) hair round 2 changes the worn hair of four people (guest, Lorenzo,
Saverio, Vladimiro), so all their panels differ. The owner saw the review page and accepted both changes.

- seated/guest/*: hair round 2, short-round rebuilt (round textured cap, pointed fringe; was a grey helmet). Intended change, see design-shots/round-1211b/W8/review.html, accepted by the owner 2026-12-11 [x]
- seated/lorenzo/*: hair round 2, curls-short: round fringe curls and a higher crown (was a straight brim). Intended change, see design-shots/round-1211b/W8/review.html, accepted by the owner 2026-12-11 [x]
- seated/saverio/*: hair round 2, swept-back-bun: the bun is a wound coil (was a plain ball). Intended change, see design-shots/round-1211b/W8/review.html, accepted by the owner 2026-12-11 [x]
- seated/vladimiro/*: hair round 2, curls-medium: clumped cloud under the curls, curls pushed out (was a box cap). Intended change, see design-shots/round-1211b/W8/review.html, accepted by the owner 2026-12-11 [x]
- standing/guest/*: hair round 2, short-round rebuilt (round textured cap, pointed fringe; was a grey helmet). Intended change, see design-shots/round-1211b/W8/review.html, accepted by the owner 2026-12-11 [x]
- standing/lorenzo-mug/*: hair round 2, curls-short: round fringe curls and a higher crown (was a straight brim). Intended change, see design-shots/round-1211b/W8/review.html, accepted by the owner 2026-12-11 [x]
- standing/lorenzo/*: hair round 2, curls-short: round fringe curls and a higher crown (was a straight brim). Intended change, see design-shots/round-1211b/W8/review.html, accepted by the owner 2026-12-11 [x]
- standing/saverio/*: hair round 2, swept-back-bun: the bun is a wound coil (was a plain ball). Intended change, see design-shots/round-1211b/W8/review.html, accepted by the owner 2026-12-11 [x]
- standing/vladimiro/*: hair round 2, curls-medium: clumped cloud under the curls, curls pushed out (was a box cap). Intended change, see design-shots/round-1211b/W8/review.html, accepted by the owner 2026-12-11 [x]
- seated/andrea/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- seated/chiara/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- seated/francesco/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- seated/desensi/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- seated/elia/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- seated/marco/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- seated/matteo/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- seated/pontarelli/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- standing/andrea-mug/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- standing/andrea/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- standing/chiara-mug/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- standing/chiara/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- standing/desensi-point/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- standing/desensi/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- standing/elia-mug/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- standing/elia/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- standing/marco-mug/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- standing/marco/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- standing/matteo-mug/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- standing/matteo/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- standing/pontarelli/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]
- standing/taha/room-315: face-decal tone fix (pixel pass): the face no longer shows a darker rectangle in this view; the legacy baseline has the bug, accepted by the owner 2026-12-11 [x]

Round 1211b W8 stage 2 (2026-12-11), proposed, waiting for the owner's look at design-shots/round-1211b/W8/berlusconi.html.
The guest becomes the default character, a 1994 Berlusconi caricature, so every guest panel differs from the legacy
grey guest. Note: the two `guest/*` rows ticked above for hair round 2 already match these panels, so the gate passes
before the owner has seen this look; do not merge this stage until these rows are ticked.

- seated/guest/*: guest is the default character, Berlusconi 1994: navy double-breasted suit, lapel pin, tie, pocket square, tan, grin, slick-back hair (was the grey guest). See design-shots/round-1211b/W8/berlusconi.html [x] accepted by the owner 2026-12-12
- standing/guest/*: guest is the default character, Berlusconi 1994: navy double-breasted suit, lapel pin, tie, pocket square, tan, grin, slick-back hair (was the grey guest). See design-shots/round-1211b/W8/berlusconi.html [x] accepted by the owner 2026-12-12
