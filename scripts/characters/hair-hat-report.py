"""The owner's report for the hair x hat fit round (round 2026-12-12, stream W20): one self-contained sheet.html.

Usage: python3 -I scripts/characters/hair-hat-report.py <W20 dir>

The W20 dir holds `before/` and `after/`, each the output of render-hair-hat-grid.mjs (panels, manifest) and
hair-hat-sheets.py (sheets), rendered from the old and the new part library. This writes <W20 dir>/sheet.html and the
images it uses in <W20 dir>/img/: a before and after strip for each listed pair, and a copy of every contact sheet.
"""
import html
import json
import pathlib
import shutil
import sys

from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
CROP = (24, 0, 116, 104)
SCALE = 2

# (head part, hair, class, reason, fix). The first three are the pairs the owner named.
PAIRS = [
    ('fun-bucket-hat', 'short-round', 'owner', 'A floating band of hair across the head and a bald-looking head: the hat hid the hair dome and left a strip at the nape.', 'Geometry: the hat is roomy (4.4 cm off the skull, taller crown) and no longer hides the dome. The hair sits inside it.'),
    ('fun-beanie', 'fun-beehive', 'owner', 'The beehive is too tall for the knit: its tip pokes through the dome and a black band shows at the nape.', 'Blocked: the beanie lists the beehive (tag and id) in conflicts.'),
    ('fun-crown', 'high-ponytail', 'owner', 'The tail floats behind the head: the crown covers the hair tie, so the tail starts under it.', 'Blocked: the crown lists the high ponytail in conflicts.'),
    ('cap-baseball', 'crew', 'class', 'Short hair under a cap: the cap hid the hair crown, so a strip of nape hair floated under a bald dome. Hit nearly every short hair under the cap, beanie, bucket hat, beret, top hat and cowboy hat.', 'Geometry: hats no longer hide the hair crown, shells are roomy and boxy, the hair shows under the rim.'),
    ('fun-cowboy-hat', 'bald', 'class', 'The cowboy crown was built inside the skull, so the bare head showed through the hat.', 'Geometry: crown, top and band rebuilt on the head box, 4.4 cm off the skull.'),
    ('fun-top-hat', 'afro', 'class', 'Bulky hair swallows the hat, or the hat sinks into the hair.', 'Blocked: afro, curls-medium, pompadour and the tall hairs (tags bun, tall, puffs, spiky, crest) under hats.'),
    ('fun-beret', 'pompadour', 'class', 'The quiff lock pokes through the beret pancake.', 'Blocked (pompadour, quiff).'),
    ('fun-bucket-hat', 'spiky', 'class', 'Spikes poke through the hat.', 'Blocked (tag spiky).'),
    ('cap-baseball', 'mohawk', 'class', 'The crest runs through the cap.', 'Blocked (mohawk, tag crest).'),
    ('fun-beanie', 'twin-buns', 'class', 'Buns poke through the knit.', 'Blocked (tag bun).'),
    ('fun-beanie', 'undercut', 'class', 'The long front lock shows through the knit.', 'Blocked for the beanie and the beret only.'),
    ('fun-party-hat', 'fun-beehive', 'class', 'The cone is buried in the beehive and reads as a bow.', 'Blocked for afro, curls-medium, pompadour, beehive; the cone stands 2 cm higher for the rest.'),
    ('sweatband', 'curls-medium', 'class', 'The band sinks into big curls.', 'Blocked for afro and curls-medium on all thin head bands; bands moved 1 cm off the skull.'),
    ('bandana-tied', 'curls-short', 'class', 'Curls poke through the bandana, which hides the crown and the fringe.', 'Blocked: 10 hairs that poke through (see the bandana grid).'),
    ('fun-crown', 'fun-bun-bows', 'class', 'The crown sits on the buns.', 'Blocked for the tall and bulky hairs.'),
]
COLOURS = ('dark', 'blond')


def blocked_pairs():
    index = json.loads((ROOT / 'public/room3d/habbo/parts/index.slim.json').read_text())['parts']

    def hit(source, other):
        return any(e == other['id'] or (e.startswith('tag:') and e[4:] in other.get('tags', [])) for e in source.get('conflicts', []))

    hairs = [p for p in index.values() if p['category'] == 'hair' and not p.get('deprecated')]
    heads = [p for p in index.values() if p['category'] in ('hat', 'headband')]
    return {h['id']: sorted(x['id'] for x in hairs if hit(h, x) or hit(x, h)) for h in heads}, len(hairs)


def strip(grid, head, hair, out):
    cells = []
    for colour in COLOURS:
        for view in ('fl', 'back'):
            path = grid / 'panels' / head / ('%s.%s.%s.png' % (hair, colour, view))
            cells.append(Image.open(path).convert('RGBA').crop(CROP))
    w, h = cells[0].size
    sheet = Image.new('RGBA', (w * 4, h), (247, 244, 236, 255))
    for k, cell in enumerate(cells):
        sheet.paste(cell, (k * w, 0), cell)
    sheet = sheet.resize((sheet.width * SCALE, sheet.height * SCALE), Image.NEAREST)
    sheet.convert('RGB').save(out, optimize=True)


def main():
    base = pathlib.Path(sys.argv[1]).resolve()
    img = base / 'img'
    (img / 'sheets').mkdir(parents=True, exist_ok=True)
    blocked, n_hair = blocked_pairs()
    heads = sorted(blocked)
    total = n_hair * len(heads)
    n_blocked = sum(len(v) for v in blocked.values())

    rows = []
    for head, hair, klass, reason, fix in PAIRS:
        for side in ('before', 'after'):
            strip(base / side, head, hair, img / ('pair-%s-%s-%s.png' % (head, hair, side)))
        state = 'blocked' if hair in blocked[head] else 'allowed'
        rows.append((head, hair, klass, reason, fix, state))

    for side in ('before', 'after'):
        for src in sorted((base / side / 'sheets').glob('*.png')):
            shutil.copyfile(src, img / 'sheets' / ('%s-%s' % (side, src.name)))

    out = []
    out.append('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Hair x hat fit, round 1212 (W20)</title>')
    out.append("""<style>
body{font:15px/1.45 system-ui,sans-serif;background:#f7f4ec;color:#232320;margin:0;padding:24px;max-width:1500px}
h1{margin:0 0 6px}h2{margin:32px 0 8px;border-top:1px solid #d9d4c4;padding-top:16px}h3{margin:18px 0 6px}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #d9d4c4;padding:8px;vertical-align:top;text-align:left}
th{background:#ece7d8}img{image-rendering:pixelated;max-width:100%}code{background:#ece7d8;padding:1px 4px}
.tag{display:inline-block;padding:1px 8px;border-radius:9px;font-size:12px}.blocked{background:#f4d6d2;color:#8a2a20}.allowed{background:#d9ecd5;color:#2c5a22}
.owner{background:#fff3c4}.note{color:#6b6960}.grid img{width:100%}details{margin:8px 0}summary{cursor:pointer;font-weight:600}
.pair{display:flex;gap:14px;flex-wrap:wrap}.pair figure{margin:0}
</style></head><body>""")
    out.append('<h1>Hair x hat and headband fit</h1>')
    out.append('<p class="note">Round 1212, stream W20. Every non-deprecated hair (%d) against every hat and headband (%d): %d pairs, rendered through the real pixel pass at room size, front-left and back, two hair colours.</p>' % (n_hair, len(heads), total))
    out.append('<h2>Result</h2><ul>')
    out.append('<li><b>%d</b> pairs checked, judged by eye on the contact sheets.</li>' % total)
    out.append('<li>About <b>315</b> were bad before: the six hats that hid the hair crown (cap, beanie, bucket hat, beret, top hat, cowboy hat) with any hair (6 x 47 = 282), plus 33 tall-hair pairs under the other hats.</li>')
    out.append('<li><b>%d</b> pairs are now blocked (the hat or headband lists the hair in <code>conflicts</code>): they stay out of the editor swap, the randomizer and the validator. The other <b>%d</b> look right or only slightly less pretty.</li>' % (n_blocked, total - n_blocked))
    out.append('<li>Most pairs were fixed by geometry (hats no longer hide the hair; roomy shells). Blocking is for hair that is too tall or too wide for the hat.</li></ul>')
    out.append('<h2>Bad pairs</h2><p class="note">Each strip: dark hair front-left and back, then blond hair front-left and back. Yellow rows are the three pairs the owner named. In a blocked row the "after" strip shows the pair on the new hat shape, for reference; the editor no longer offers it.</p>')
    out.append('<table><tr><th>Pair</th><th>What was wrong</th><th>Before</th><th>After</th><th>Fix</th></tr>')
    for head, hair, klass, reason, fix, state in rows:
        cls = ' class="owner"' if klass == 'owner' else ''
        out.append('<tr%s><td><b>%s</b><br>+ %s<br><span class="tag %s">%s</span></td><td>%s</td>' % (cls, html.escape(hair), html.escape(head), state, state, html.escape(reason)))
        for side in ('before', 'after'):
            out.append('<td><img src="img/pair-%s-%s-%s.png" width="368" alt="%s"></td>' % (head, hair, side, side))
        out.append('<td>%s</td></tr>' % html.escape(fix))
    out.append('</table>')
    out.append('<h2>Blocked hairs per hat</h2><table><tr><th>Hat or headband</th><th>Blocked</th><th>Hairs</th></tr>')
    for head in heads:
        out.append('<tr><td>%s</td><td>%d</td><td>%s</td></tr>' % (html.escape(head), len(blocked[head]), html.escape(', '.join(blocked[head]))))
    out.append('</table>')
    out.append('<h2>Full grids</h2><p class="note">Every hair on every hat, before and after. Left cell: front-left, right cell: back. Blocked cells are crossed out in red in the "after" grids.</p>')
    for head in heads:
        out.append('<details><summary>%s</summary>' % html.escape(head))
        for colour in COLOURS:
            for page in (1, 2):
                name = '%s.%s.%d.png' % (head, colour, page)
                out.append('<h3>%s, %s hair, page %d</h3><div class="pair grid">' % (html.escape(head), colour, page))
                for side in ('before', 'after'):
                    out.append('<figure style="flex:1 1 640px"><figcaption>%s</figcaption><img loading="lazy" src="img/sheets/%s-%s" alt="%s %s"></figure>' % (side, side, name, side, name))
                out.append('</div>')
        out.append('</details>')
    out.append('</body></html>')
    (base / 'sheet.html').write_text('\n'.join(out))
    print('wrote', base / 'sheet.html', len(rows), 'pairs,', total, 'checked,', n_blocked, 'blocked')


main()
