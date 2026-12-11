"""The painted face grid (8 x 16 art pixels), extracted from export.py (task T2).

src/lib/characters/paint.ts ports this exactly. Standard library only.
"""

def face_grid(look):
    """The painted face on an 8 x 16 art-pixel grid, one row per screen pixel.

    The flat face panel is about 7 x 11 art pixels in the room, so this grid
    lands each eye on two art pixels. Eyes are three rows tall and two
    columns wide with the white beside the iris; brows are one art pixel; the
    mouth is a small symmetric smile. The grid mirrors around x = 3.5, the
    same axis as the head, so a 3/4 view never shows a lopsided face.
    """
    rows = [['.'] * 8 for _ in range(16)]

    def put(x, y, ch):
        if 0 <= x < 8 and 0 <= y < 16:
            rows[y][x] = ch

    def box(x0, y0, x1, y1, ch):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                put(x, y, ch)

    glasses = look.get('glasses')
    guest = look.get('guest', False)
    if look.get('browthin'):
        # Chiara: one soft pixel above each lens, thinner than the men's brows
        put(1, 10, 'B')
        put(6, 10, 'B')
    elif not glasses and not guest:
        box(1, 9, 2, 10, 'b')
        box(5, 9, 6, 10, 'b')
    # eyes: iris two columns wide, white on the outside, three rows tall
    box(1, 6, 2, 8, 'p')
    box(5, 6, 6, 8, 'p')
    box(1, 7, 1, 8, 'w')
    box(6, 7, 6, 8, 'w')
    if look.get('lash'):
        # one dark flick on the outer top corner of each eye
        put(1, 8, 'k')
        put(6, 8, 'k')
        if look.get('lash') == 2:
            # a second flick beyond the outer corner: a visible lash line
            put(0, 8, 'k')
            put(7, 8, 'k')
    if not guest:
        # nose: one shade cell under the bridge
        box(3, 4, 4, 5, 'n')
        # mouth: flat middle with raised corners, or Chiara's fuller rose lip
        if look.get('fuller_lips'):
            box(3, 1, 4, 1, 'r')
            box(2, 2, 5, 2, 'm')
            put(2, 3, 'm')
            put(5, 3, 'm')
        else:
            box(3, 2, 4, 2, 'm')
            put(2, 3, 'm')
            put(5, 3, 'm')
        if look.get('blush'):
            box(0, 4, 0, 5, 'l')
            box(7, 4, 7, 5, 'l')
        if look.get('beard') and look.get('stache', True):
            box(3, 4, 4, 4, 'b')
    if glasses:
        for x0, x1 in ((0, 3), (4, 7)):
            box(x0, 9, x1, 9, 'g')
            box(x0, 5, x1, 5, 'g')
            box(x0, 5, x0, 9, 'g')
            box(x1, 5, x1, 9, 'g')
        box(3, 7, 4, 7, 'g')
        if glasses == 'round':
            for x, y in ((0, 5), (0, 9), (3, 5), (3, 9),
                         (4, 5), (4, 9), (7, 5), (7, 9)):
                put(x, y, '.')
    return [''.join(row) for row in rows]
