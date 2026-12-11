# Room 310 isometric art style

## Visual target
Crisp, friendly Habbo-like pixel art, not a miniature photoreal office. Use chunky silhouettes, large heads, dark coloured outlines, flat two-tone surfaces and selective detail. Keep the real room's beige floor, cool white furniture, one oxblood west wall and dusty red chairs. No gradients, antialiasing, blur, realistic texture, pure black or pure white.

## Pixel scale and projection
- Zoom 1 means one art pixel per source pixel. Display at 2 CSS px below 600 px viewport width and 3 CSS px at 600 px and up, nearest neighbour only.
- Vertical model scale is exactly **45 art pixels per metre**. A 75 cm desk is 34 px high; a 45 cm chair seat is 20 px high.
- Project floor x/y with `(screen x, screen y) = ((x-y)*320/9, (x+y)*160/9)`, in metres, then snap vertices to whole pixels. Thus one 60 x 30 cm floor tile has a 32 x 16 px diamond. Project z upward at 45 px/m.
- Orthographic camera: elevation 26.565 degrees, azimuth `45 + k*90` degrees. The 45 px/m z scale differs from an unsnapped physical projection by less than 0.03 px/m.
- The normal avatar is 80 px standing and **60 px seated**, including hair and shoes. Other heights scale standing height; seated avatars keep the 60 px chair fit.
- Reference canvases: desk 144 x 128 px, Matteo 160 x 112 px, corner 256 x 224 px. Their `@4x` files are exact 4x nearest-neighbour enlargements.

## Palette
`palette.json` is the only colour source. Indices below are zero-based. For the eleven room/material groups, each triple is `[outline, shadow, lit]`.

| Group | Indices | Main use |
|---|---:|---|
| floor | 0-2 | beige tiles; 0 is grout, 2 is the default tile, 1 is sparse variation |
| wall-white | 3-5 | white walls, protection panels, blinds |
| wall-red | 6-8 | west wall only; burgundy clothing may reuse it |
| desk | 9-11 | white desktops, cupboards, whiteboard, white cloth |
| chair-red | 12-14 | dusty red upholstered office chairs |
| chair-black | 15-17 | black mesh chairs and dark grey cloth |
| metal | 18-20 | aluminium, chair bases, grey cloth |
| plastic-dark | 21-23 | monitor bodies, keyboards, black cloth |
| screen | 24-26 | dim teal screens and navy/teal garments |
| wood | 27-29 | cardboard, wood, khaki and beige garments |
| plant | 30-32 | foliage only, never Matteo's trousers |
| skin | 33-38 | six light-to-dark skin tones |
| hair | 39-46 | near-black, five browns, blond, grey |
| cloth | 47-55 | track teal, dark green, denim, hoodie blue, burgundy, yellow |

Skin uses the next darker skin index as its shadow; index 38 uses 21. Hair uses the previous darker hair index as its shadow; 39 uses 21, and 46 uses 19. Cloth shade pairs are 47/48, 49/50, 51/52, 52/53, 7/54 and 28/55 (shadow/lit). Reuse desk 10/11 for white, plastic 22/23 for black, metal 19/20 for grey, screen 21/25 for navy and wood 28/29 for khaki.

## Outlines
- One art pixel, drawn on the visible outer silhouette and on depth or normal discontinuities. Draw an edge once, never as a two-pixel double stroke. A 2:1 diagonal uses side-connected pixels, normally 2 horizontal px per 1 vertical px; never leave dotted gaps.
- Use index 0, 3, 6, 9, 12, 15, 18, 21, 24, 27 or 30 for its respective room/material group. Skin outline is 40, hair outline 15, cloth outline 21 unless a darker cloth partner is specified.
- Outline separate avatar parts where they overlap: hair/face, neck/shirt, arms/torso and legs/shoes. Do not outline individual face pixels, fingers, fabric folds or every mesh wire.
- Internal prop seams may use the group shadow when a full outline would look noisy. Floor tiles use only 1 px grout, with no extra object-style contour.
- Back wall top and exposed cut edges get 1 px outlines. Front walls cut to 15 cm use the same rule.

## Toon light
- Exactly two surface tones per material: lit and shadow. The outline is separate, not a third shading step.
- Key light always comes from the **top-left of the screen**, in all four views. Top and screen-left planes are lit; screen-right and downward planes are shadowed. Rotate the light with the camera.
- Use broad planes, not dithered shading. A single 1 px lit edge is allowed on monitor glass and metal. No cast-shadow gradients; contact shadows are one flat floor-shadow shape.
- Floor tiles are mostly lit 2, with a deterministic sparse subset (about one in five) in shadow 1. Never use an alternating checkerboard.
- Screens stay dim and blue-teal so faces and red chairs remain the strongest accents.

## Avatar construction
- Normal standing height: 80 px. Head including hair: 26 px high and 24-27 px wide; torso 24 px; legs and shoes 30 px. The head is about one third of total height.
- Normal seated height: 60 px from shoe soles to hair crown. Seat top is 20 px above floor. Use 8-10 px horizontal thighs on the seat, knees offset 5-6 px toward the viewer/lower-left, vertical calves and both shoes visible.
- Heads are slightly wider than shoulders. Sleeves are about 6 px wide at the upper arm; hands are 3 x 4 px mitten shapes; shoes are chunky 8-11 px long wedges. Avoid anatomical detail smaller than 2 px except face features.
- Face art is a 16 x 16 px texture on the front head plane. Keep 1 px clear inside the head outline. Hair may cover the top and outer two columns.

## Face pixel rules
- Default eyes: two 3 x 2 px white blocks at `(3,6)` and `(10,6)`, with 1 x 2 px dark pupils at `(4,6)` and `(11,6)`. Brows are 3 x 1 px at y=4.
- Nose: one skin-shadow pixel at `(8,9)`. Mouth: 3 x 1 px at `(7,12)`; a smile may add one pixel at `(6,11)` and `(10,11)`.
- Glasses: 1 px frames around x=2..6 and x=9..13, y=5..8; bridge at y=6, x=7..8. Keep pupils visible. Round glasses use clipped corners, not curves.
- Beard/stubble: skin-shadow pixels from y=11 downward and along the outer face columns. Full beard uses hair shadow, moustache is 5 x 1 px at y=10. Preserve the mouth.
- Blink swaps each 3 x 2 eye for a 3 x 1 dark line at y=7. Do not scale or rotate the face texture with smoothing.

## Recognising the real people
Prioritise in this order: **hair silhouette and colour, signature item, outfit colour blocking, glasses/facial hair, height**. Do not chase photoreal facial likeness on 16 px.
- Each person's look is set by their own character file (`characters/room310/<id>.json`); this guide does not describe real people. Keep the one signature item the file defines (a hidden variant stays hidden).
- Give each person one unmistakable feature visible at 1x before adding secondary pixels. Omit any detail that makes the face noisy.

## Whiteboard and references
The only legible placeholder is exactly **"Room 310"**, in a hand-pixeled 5 x 7 font, plastic-dark 21 on desk-lit 11. Use one-pixel strokes and one-pixel letter spacing; place it in the upper-left area with a 4 px left and top margin. Give zero an inner diagonal or centre detail so it cannot read as 6 after wall shear. Do not reproduce scan handwriting. Windows use 10-12 broad vertical blind slats, about 3 px lit face plus 1 px seam where space allows.
- `desk.png`: one white 160 x 80 cm desk, monitor, three suggested rows of keyboard keys and one dusty red office chair on beige tiles.
- `matteo.png`: Matteo standing and seated at the stated scale, with the same head and outfit in both poses. The seated pose must show horizontal thighs and vertical calves.
- `corner.png`: north-west corner with full-height red west wall, its white 75-110 cm protection panel, white north wall, whiteboard, vertical blinds, tiled floor and 60 cm cardboard box.
- Every nontransparent source pixel must exactly match a palette entry. Upscales use nearest neighbour, never a resampling filter.
