"""Which hair a hat or headband cannot be worn over (round 2026-12-12, stream W20).

A hat that does not hide the hair sits on the hair dome, so a hair that stands higher or wider than the hat's shell
pokes through it, swallows the hat or leaves the hat floating. Parts list these in `conflicts` (`validateLook`, the
editor and the randomizer never pair them). Entries are part ids or `tag:<name>` for every hair with that tag, so a
new tall hair that carries one of the tags is blocked under these hats without touching them.

Pure data, no Blender import. The lists come from the contact sheets in design-shots/round-1212/W20.
"""

# hair that is too tall, too wide or too spiky for a closed hat: buns, spikes, crests, puffs, quiffs, big curls,
# the high ponytail (its knot stands on top) and the side shave (its long top lock lies over the crown)
TALL_HAIR = [
    'afro', 'curls-medium', 'quiff', 'fun-side-shave', 'fun-liberty-spikes', 'high-ponytail',
    'tag:bun', 'tag:spiky', 'tag:crest', 'tag:tall', 'tag:puffs',
]


def _list(*drop, add=()):
    """TALL_HAIR without the entries in `drop`, plus `add` (round W20c: each hat has its own list, from the grid)."""
    return [entry for entry in TALL_HAIR if entry not in drop] + list(add)


# Every closed hat blocks the undercut: its long front lock lies over the crown and shows through the felt.
# top hat: the crown stands on the hair, so the ponytail knot, the clown puffs and the liberty spikes fit inside it
TOP_HAT = _list('fun-liberty-spikes', 'high-ponytail', 'tag:puffs', add=['undercut'])
# cowboy hat: the spiky crops, the ponytail knot and the liberty spikes fit inside the taller crown
COWBOY = _list('tag:spiky', 'fun-liberty-spikes', 'high-ponytail', add=['fun-spiky-anime', 'undercut'])
# bucket hat: the side shave fits (the short spiky crop still leaves a dot on the crown)
BUCKET = _list('fun-side-shave', add=['undercut'])
# baseball cap: the ponytail knot comes out through the gap above the strap
CAP = _list('high-ponytail', add=['undercut'])
# beret: the ponytail knot fits over the pancake; the flat top of the crew cut still leaves a streak on it
BERET = _list('high-ponytail', add=['undercut', 'crew'])
# a snug knit hat: the full list and the undercut
BEANIE = TALL_HAIR + ['undercut']
SNUG_HAT = BEANIE

# a crown or a wreath that sits on the hair: the big and tall hairs bury it, a tied-up knot is covered by it
SUNK_BY_BULK = ['afro', 'curls-medium', 'curly-mop', 'high-ponytail', 'tag:bun', 'tag:tall']

# the party cone is small and stands on the crown: the bulky hair swallows it, buns, crests and spikes crowd it
# (round W21: the quiff, the side shave, the ponytail knot and the clown puffs sit beside the cone and fit)
PARTY = _list('quiff', 'fun-side-shave', 'high-ponytail', 'tag:puffs')

# a thin band or wire over the hair: only the biggest curls swallow it
BAND = ['afro', 'curls-medium']

# the bandana hides the hair crown and the fringe but not these (they have no crown part or are wild)
BANDANA = [
    'afro', 'curls-medium', 'curls-short', 'curly-mop', 'curly-long', 'fun-clown-puff', 'high-ponytail',
    'ponytail-low', 'short-dark', 'swept-back-bun',
]
