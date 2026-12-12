"""Which hair a hat or headband cannot be worn over (round 2026-12-12, stream W20).

A hat that does not hide the hair sits on the hair dome, so a hair that stands higher or wider than the hat's shell
pokes through it, swallows the hat or leaves the hat floating. Parts list these in `conflicts` (`validateLook`, the
editor and the randomizer never pair them). Entries are part ids or `tag:<name>` for every hair with that tag, so a
new tall hair that carries one of the tags is blocked under these hats without touching them.

Pure data, no Blender import. The lists come from the contact sheets in design-shots/round-1212/W20.
"""

# hair that is too tall, too wide or too spiky for a hat or a cap: buns, spikes, crests, puffs, quiffs, big curls,
# the high ponytail (its knot stands on top) and the side shave (its long top lock lies over the crown)
TALL_HAIR = [
    'afro', 'curls-medium', 'quiff', 'fun-side-shave', 'fun-liberty-spikes', 'high-ponytail',
    'tag:bun', 'tag:spiky', 'tag:crest', 'tag:tall', 'tag:puffs',
]

# a snug knit hat or a beret: the undercut's long front lock also lies over the top and shows through the fabric
SNUG_HAT = TALL_HAIR + ['undercut']

# a crown or a wreath that sits on the hair: the big and tall hairs bury it, a tied-up knot is covered by it
SUNK_BY_BULK = ['afro', 'curls-medium', 'curly-mop', 'high-ponytail', 'tag:bun', 'tag:tall']

# the party cone is small: only the bulky hair swallows it
PARTY = ['afro', 'curls-medium', 'tag:tall']

# a thin band or wire over the hair: only the biggest curls swallow it
BAND = ['afro', 'curls-medium']

# the bandana hides the hair crown and the fringe but not these (they have no crown part or are wild)
BANDANA = [
    'afro', 'curls-medium', 'curls-short', 'curly-mop', 'curly-long', 'fun-clown-puff', 'high-ponytail',
    'ponytail-low', 'short-dark', 'swept-back-bun',
]
