"""Constants of the character format (version 1), Python side.

Mirrors src/lib/characters/types.ts and docs/characters/FORMAT.md. `check_parts.py --formats`
parses types.ts and fails when a list here drifts from it. Standard library only.
"""

import re

SLOTS = ['hair', 'beard', 'moustache', 'hat', 'headband', 'eyewear', 'ear-l', 'ear-r', 'nose',
         'brow-piercing', 'lip-piercing', 'neck-a', 'neck-b', 'top', 'outer', 'bottom', 'shoes',
         'wrist-l', 'wrist-r', 'back', 'waist', 'chest']

CATEGORIES = ['hair', 'beard', 'moustache', 'hat', 'headband', 'eyewear', 'earring', 'piercing',
              'neck', 'top', 'outer', 'bottom', 'shoes', 'wrist', 'bag', 'belt', 'pin', 'head',
              'tattoo']

CATEGORY_DEFAULT_SLOTS = {
    'hair': ['hair'], 'beard': ['beard'], 'moustache': ['moustache'], 'hat': ['hat'],
    'headband': ['headband'], 'eyewear': ['eyewear'], 'earring': ['ear-l', 'ear-r'],
    'piercing': ['nose', 'brow-piercing', 'lip-piercing'], 'neck': ['neck-a', 'neck-b'],
    'top': ['top'], 'outer': ['outer'], 'bottom': ['bottom'], 'shoes': ['shoes'],
    'wrist': ['wrist-l', 'wrist-r'], 'bag': ['back'], 'belt': ['waist'], 'pin': ['chest'],
    'head': [], 'tattoo': [],
}

CHANNEL_FAMILIES = ['hair', 'skin', 'cloth', 'frame']
SEATED_MODES = ['show', 'hide', 'floor']
# Parts and character files are CC0 only (LICENSE-ASSETS): the library accepts nothing else.
LICENCES = ['CC0-1.0']
# `source` META key: who wrote the part. Absent means DEFAULT_SOURCE, so older parts stay valid.
PART_SOURCES = ['human', 'ai-assisted']
DEFAULT_SOURCE = 'human'
PATTERN_IDS = ['plain', 'stripes-h', 'stripes-v', 'plaid', 'check', 'dots', 'colourblock']
RIG_NODES = ['torso', 'head', 'arm-l', 'arm-r', 'legs']
POSES = ['seated', 'stand', 'mug', 'point']

ID_PATTERN = re.compile(r'^[a-z0-9][a-z0-9-]{0,40}$')
HEX_PATTERN = re.compile(r'^#[0-9a-f]{6}$')

# pose -> the pose suffix of the rig nodes it owns (FORMAT.md 3.1)
POSE_NODES = {
    'seated': {'arm-l': 'desk', 'arm-r': 'desk', 'legs': 'seated'},
    'stand': {'arm-l': 'hang', 'arm-r': 'hang', 'legs': 'stand'},
    'mug': {'arm-l': 'mug', 'arm-r': 'mug'},
    'point': {'arm-r': 'point'},
}
# the suffixes a rig node may carry
VALID_SUFFIXES = {
    'torso': set(), 'head': set(),
    'arm-l': {'desk', 'hang', 'mug'}, 'arm-r': {'desk', 'hang', 'mug', 'point'},
    'legs': {'seated', 'stand'},
}
# poses that live in <id>.glb and in <id>.stand.glb
SEATED_FILE_SUFFIXES = {'desk', 'seated'}
STAND_FILE_SUFFIXES = {'hang', 'stand', 'mug', 'point'}

MAX_OPTION_VARIANTS = 8

# Per-part triangle budgets, seated and standing counted separately (spec 5.6).
# `legacy` parts wrap today's hand-built geometry, some of which is bigger (Lorenzo's
# curls are 1576 tris); they get the legacy ceiling and the 2900 roster gate still applies.
TRI_BUDGET = {
    'hair': 700, 'beard': 450, 'moustache': 200, 'hat': 300, 'headband': 200, 'eyewear': 300,
    'earring': 120, 'piercing': 120, 'neck': 120, 'top': 700, 'outer': 600, 'bottom': 300,
    'shoes': 200, 'wrist': 120, 'bag': 250, 'belt': 120, 'pin': 120, 'head': 700, 'tattoo': 60,
}
LEGACY_TRI_CEILING = 1700
MEDIAN_PART_BYTES = 16 * 1024  # raised from 12 KB on 2026-12-12 (owner OK): the hair-B and hair-C styles run 12-26 KB
HAIR_PART_BYTES = 25 * 1024
LIBRARY_BYTES = 4_000_000  # raised to 4 MB on 2026-12-12 (owner OK): parts load only in the editor, never on the room path
PACK_BYTES = 600 * 1024

# categories that carry geometry; `head` is the base body (jaw shapes), `tattoo` is painter data
GEOMETRY_CATEGORIES = [c for c in CATEGORIES if c != 'tattoo']
