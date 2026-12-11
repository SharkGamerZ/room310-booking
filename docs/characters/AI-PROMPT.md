# AI prompt: write one character look

Use this in your own AI chat. The model returns one JSON object; save it as `characters/room310/<slug>.json`, then
run:

    npm run characters:check
    npm run character -- <slug>

A photo you attach stays in that chat. Never commit it, and never paste someone's photo into an issue or a pull
request.

The part list below comes from `parts/index.slim.json`. It grows as parts are added; when the check names an unknown
id, use an id from the current index instead.

---

You write one character look file for the Room 310 booking app. It is a JSON object that validates against the JSON
Schema in `characters/schema/character-1.schema.json` (format version 1). The field reference is in
`characters/README.md`; the starting template is `characters/_template.json`.

Output one JSON object only, with no Markdown fence and no explanation before it. After the object, add one line
starting with `Guessed:` that lists every value you invented.

Rules:

- `version` is `1`. `id` is lowercase letters, digits and hyphens, starts with a letter or digit, and equals the file
  name.
- `body` is required: `height` in metres from 1.40 to 2.10, `build` one of `slim`, `average`, `broad`, `curvy`,
  `legs` one of `short`, `average`, `long`, `head` one of `standard`, `soft`, `square`, `skin` a colour.
- `face` is required: `eyes.style` (`round`, `narrow`, `wide`), `eyes.color`, `brows.style` (`straight`, `thin`,
  `thick`, `none`), `brows.color`, `mouth.style` (`smile`, `full`, `flat`, `grin`, `none`), `mouth.color`, `nose` (`none`, `small`,
  `wide`). `face.extras` may contain `blush`, `freckles`, `lashes`, `lashes-long`, `beauty-mark`.
- `wear` maps a slot to one worn item. Include `top` and `bottom` (or a one-piece that fills both). Empty `shoes`
  means bare feet.
- A worn item is `{"id": "...", "colors": {"channel": "#rrggbb"}, "options": {"name": "value"}}`. `id` is required.
  Use only the channel names the part declares. Colours are lowercase `#rrggbb`. Missing colours use the part
  default.
- Use only the part ids in the list below. If a slot you need has no part in the list, leave it out and name it on
  the `Guessed:` line; never invent an id.
- Optional: `aliases` (other names for this person), `github` (their GitHub username), `tattoos` (list of
  `{id, side, color}`), `mug` (`{"color": "#rrggbb"}`), `screen` (`code`, `terminal`, `slides`, `paper`, `plot`,
  `browser`).
- Keep the file under 4096 bytes and at most 24 worn items, tattoos included. Keep the triangle count at or below
  2900.
- Unknown keys are errors. Do not add comments or extra fields.

Parts in the current library:

| Category | id | Slots | Channels (default) |
|---|---|---|---|
| hair | `short-crop` | hair | `main` #221c1e, `fade` #8e684e |
| top | `tee-crew` | top | `main` #8e8f91, `skin` #e8b592 |
| shoes | `sneakers-low` | shoes | `main` #e3e3db, `sole` #b0b1a9 |

`head/standard` is the head shape, selected by `body.head`, not a worn item. A part with `slots: []` is never put in
`wear`.

Describe the person you want after this line: describe the body, face, hair, clothes, colours and accessories.
