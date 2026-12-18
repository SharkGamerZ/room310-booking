"""The people colour table: group name -> (light, mid, dark, outline).

Extracted unchanged from scripts/room3d/habbo/export.py (task T2). The mid tone
is the flat material colour. export.py adds its room colours to the same dict.
Standard library only.
"""

# ---------------------------------------------------------------- colours
# (light, mid, dark, outline); the mid tone is the flat material colour.
G = {
    'floor': ('#E3D7B8', '#CDBF9C', '#A89A7C', '#7E735C'),
    'grout': ('#D3C5A3', '#D3C5A3', '#D3C5A3', '#D3C5A3'),
    'shadow': ('#C9BB98', '#C9BB98', '#C9BB98', '#C9BB98'),
    'pshadow': ('#B4B7AE', '#B4B7AE', '#B4B7AE', '#B4B7AE'),
    'wall': ('#F3F1E8', '#E2E0D6', '#C9C8BE', '#8B8D89'),
    'red': ('#A24E5C', '#86404B', '#6B2F3B', '#3C2029'),
    'panel': ('#EDEBE2', '#D8D6CC', '#BDBCB3', '#8B8D89'),
    'cupb': ('#F7F6F0', '#E6E5DD', '#CFCEC6', '#8E908B'),
    'cupdk': ('#DAD8CE', '#C4C2B8', '#AAA89F', '#7C7B74'),
    'glass': ('#A8D4E8', '#93C3DB', '#7DAFC9', '#4F7F98'),
    'sky': ('#CFE6EE', '#BCD9E4', '#A8CAD7', '#7896A3'),
    'blind': ('#F1EFE6', '#DDDBD1', '#C4C2B8', '#8D8B83'),
    'alu': ('#D5DADB', '#B3BBBE', '#939DA2', '#5E676C'),
    'desk': ('#F6F6F0', '#DADDD8', '#BCC0BC', '#7F8586'),
    'chair': ('#C9716B', '#A85652', '#874341', '#552829'),
    'chairk': ('#55595E', '#3E4247', '#2E3135', '#141618'),
    'plastic': ('#4E565B', '#363E43', '#262D31', '#121619'),
    'metal': ('#C8CFCF', '#9EA8AC', '#78838A', '#4B545B'),
    'bezel': ('#3E464D', '#2C3238', '#20252A', '#0E1114'),
    'screen': ('#22374A', '#22374A', '#22374A', '#0E1114'),
    'kbd': ('#59626A', '#3E464D', '#2E353A', '#15191C'),
    'paper': ('#FBFBF6', '#E9E9E1', '#D2D2C8', '#9FA09A'),
    'board': ('#FBFBF8', '#EEEFEA', '#DCDDD7', '#9CA3A6'),
    'card': ('#D2A773', '#B4885A', '#93694A', '#5C412C'),
    'tape': ('#E6D2A6', '#D1BC8E', '#B9A476', '#7E6C4A'),
    'wood': ('#B2875A', '#946B45', '#765338', '#4A3222'),
    'mug-w': ('#FAFAF4', '#E2E2DA', '#C6C7BF', '#8E918C'),
    'mug-r': ('#D45A4E', '#B4463D', '#923832', '#5E2220'),
    'mug-y': ('#E9C25A', '#CDA344', '#A88234', '#6B511F'),
    'mug-b': ('#5C8FC9', '#4776AE', '#385E8C', '#203858'),
    'coat': ('#6F8A5A', '#5A7449', '#475D3A', '#2B3A23'),
    'scarf': ('#D9A24A', '#BD8536', '#9A6A2A', '#5E3F17'),
    'plum': ('#8E4F9E', '#743E82', '#5B3066', '#33173A'),
    'plumcap': ('#E8E0EE', '#CFC4D8', '#B3A6BF', '#6E6278'),
    'crate': ('#6C8C6A', '#577456', '#455D44', '#26352A'),
    'tree': ('#4F8C4B', '#3D733C', '#2E5A2F', '#173319'),
    'pot': ('#C4523E', '#A44133', '#833428', '#4D1C15'),
    'star': ('#F7D45A', '#E9BB3A', '#C99A26', '#7A5A10'),
    'pc': ('#3A3F45', '#2A2E33', '#1F2226', '#0B0C0E'),
    'pcfront': ('#2F343A', '#24282D', '#1A1D21', '#0B0C0E'),
    'label': ('#F4F1E4', '#E2DFD2', '#CAC7BA', '#8C8A80'),
    'orange': ('#E8893A', '#CC7029', '#A8581E', '#64320F'),
    'plant': ('#6BAF5C', '#56954A', '#437A3A', '#244722'),
    'bag-k': ('#4A4E55', '#363A40', '#282B30', '#111214'),
    'bag-b': ('#5F7EA6', '#4C698E', '#3D5574', '#213248'),
    'radiator': ('#F4F3EE', '#E1E0DA', '#C8C7C1', '#8F8E89'),
    'lip': ('#C07563', '#C07563', '#C07563', '#C07563'),
    'lip-beard': ('#D08C82', '#C0796E', '#A5645B', '#6E403A'),
    'eyew': ('#FFFFFF', '#FBFBF6', '#EDEDE6', '#B9B9B2'),
    # people: skin
    'skin': ('#F6D2B4', '#E8B592', '#CE9472', '#9A5F45'),
    'skin-o': ('#EFC4A0', '#DDA882', '#C18A66', '#8C5940'),
    'skin-t': ('#D9A47C', '#C08A63', '#A0704E', '#6E4632'),
    'skin-cheek': ('#F1C9A9', '#E3B18D', '#C8936F', '#95604A'),
    'skin-o-cheek': ('#EABE9A', '#D7A47D', '#BB8560', '#87543D'),
    'skin-t-cheek': ('#D39F77', '#BA845D', '#9B6B49', '#69432F'),
    # hair
    'h-lor': ('#4A362C', '#3A2A23', '#2C201B', '#140E0B'),
    # Warmer and a little lighter than Lorenzo and Elia (his photo's curls
    # catch the light), but darker than the round-2 chestnut, which the owner
    # found too light: with the mop and the fringe on the forehead, the value
    # still tells the dark-haired young men apart at room size.
    'h-mat': ('#614433', '#4D3427', '#3B281E', '#1B110C'),
    # Chiara: reddish auburn from the roots down, one continuous mass. The
    # cap, the back sheet and the locks share this colour; h-chi-r is only a
    # slightly warmer streak tone, so no seam shows between crown and lengths.
    # (owner 2026-12-10: a darker, natural deep red-brown, not copper)
    'h-chi': ('#8A4430', '#6E3424', '#4A2218', '#240F09'),
    'h-chi-r': ('#964C36', '#7A3A2A', '#552819', '#2A110A'),
    'h-francesco': ('#3B2F33', '#2C2326', '#211A1C', '#0D0A0B'),
    # Lighter chestnut than the dark-haired group (Lorenzo, Matteo, Elia, Francesco,
    # Saverio): at room size the hair value is what tells him apart.
    'h-vla': ('#916747', '#7C5638', '#64442C', '#352316'),
    'h-eli': ('#3A2B24', '#2C201B', '#211814', '#0E0A08'),
    'h-mar': ('#80603F', '#6B4E33', '#563E28', '#2E2014'),
    # Andrea's current cut: short dark brown hair, and the beard in the same
    # colour (owner, 2026-12-09; the reference photo shows older long hair).
    # The owner then asked for almost black (2026-12-09): a very dark brown,
    # darker than Lorenzo's and Matteo's but still readable as hair.
    'h-and': ('#2A1F18', '#241A14', '#1B1310', '#100B08'),
    'b-and': ('#2A1F18', '#241A14', '#1B1310', '#100B08'),
    # Andrea's beard shell: about 82% hair colour and 18% skin (owner round 2,
    # 2026-12-10: closer to the hair so the moustache is no longer a stand-alone
    # dark bar); the jawline edge is about 94% hair colour.
    'b-and-s': ('#4D3D30', '#453428', '#392921', '#261912'),
    'b-and-j': ('#362920', '#2F221B', '#251A15', '#18100B'),
    'h-tah': ('#2E2729', '#221C1E', '#191416', '#080607'),
    'h-des': ('#5A4636', '#4A392C', '#3B2D23', '#1F1711'),
    'h-des2': ('#8A7564', '#7A6656', '#6A5848', '#3E3128'),
    'h-sav': ('#3E2E26', '#30231D', '#241A16', '#100B09'),
    'b-vla': ('#5F422C', '#4E3523', '#3D291B', '#1F140C'),
    'b-vla-l': ('#6B4A31', '#5A3E29', '#493222', '#24180F'),
    'b-des-l': ('#6A625A', '#544D47', '#403A35', '#24211E'),
    'stubble': ('#EFC4A0', '#DDA882', '#C18A66', '#8C5940'),
    'bandana': ('#2E2E33', '#232327', '#1A1A1E', '#08080A'),
    # clothes
    'l-navy': ('#3C4D73', '#2E3D5E', '#24304A', '#111829'),
    'l-teal': ('#3FB5BE', '#2E9AA3', '#247C84', '#11434A'),
    'l-sky': ('#9FDCE6', '#86C6D2', '#6CAAB6', '#3A6E78'),
    'l-pants': ('#DCD8CA', '#C7C3B4', '#ADA999', '#77746A'),
    'l-tee': ('#A2A3A5', '#8E8F91', '#797A7C', '#4A4B4D'),
    # Short-sleeve hems: one tone darker than the tee, so the cloth step
    # survives the room-size pixel pass where a 0.5 cm shoulder is sub-pixel.
    'l-tee-d': ('#8E8F91', '#797A7C', '#66676A', '#3E3F41'),
    'm-teal': ('#93ABAC', '#7A9395', '#627A7D', '#3E4F52'),
    'm-teal-d': ('#7E9698', '#667E80', '#50666A', '#324448'),
    'm-teal-dd': ('#5E7678', '#486064', '#364A4E', '#223236'),
    'm-white': ('#F5F5EF', '#DEDFD8', '#C5C8C1', '#8E918C'),
    'm-zip': ('#C2C4C4', '#A4A6A6', '#868888', '#505252'),
    'm-print-b': ('#6A66E8', '#4A46D8', '#3A36B0', '#1E1B66'),
    'm-print-l': ('#8E8AF2', '#6E6AE2', '#5753C4', '#2C2880'),
    'm-print-k': ('#2E2E36', '#1E1E26', '#16161C', '#09090C'),
    'm-pants': ('#4A6E55', '#3A5A45', '#2D4737', '#172A20'),
    'sneak': ('#FBFBF6', '#E3E3DB', '#C9CAC2', '#8E918C'),
    'sole': ('#C9CAC2', '#B0B1A9', '#97988F', '#6A6B65'),
    'c-tee': ('#FAFAF5', '#E6E6DF', '#CDCEC7', '#93968F'),
    'c-tee-d': ('#E6E6DF', '#CDCEC7', '#B4B5AE', '#82857E'),
    'c-rib': ('#F4F4EE', '#DFE0D9', '#C6C7C0', '#8E918C'),
    # Chiara's neckline: a soft shadow tone of her skin for the cleft
    'skin-cleft': ('#E6AC8C', '#D4977A', '#B87C5F', '#7A4A38'),
    'c-pants': ('#3D3D42', '#2F2F34', '#242428', '#0F0F11'),
    'c-cargo': ('#4B4B52', '#3D3D43', '#2F2F34', '#151517'),
    'c-shoe': ('#D6D8D4', '#BEC0BC', '#A2A4A0', '#64665F'),
    'vans': ('#8FA095', '#76877C', '#606F66', '#3A453E'),
    'z-white': ('#F2F1EA', '#DCDBD3', '#C3C3BB', '#8A8C86'),
    'z-navy': ('#2F3D57', '#263249', '#1D263A', '#0C1220'),
    'z-pants': ('#35353A', '#29292E', '#1F1F23', '#0D0D0F'),
    'boot': ('#2E2B2B', '#211F1F', '#181616', '#060505'),
    'boot-y': ('#E2C24E', '#E2C24E', '#E2C24E', '#E2C24E'),
    'denim': ('#6F93B8', '#5A7EA3', '#486887', '#2A3F57'),
    'gorilla': ('#4A4548', '#363134', '#262224', '#0E0C0D'),
    'gface': ('#9C8A7C', '#857466', '#6E5F53', '#3E342D'),
    'v-black': ('#3A3A3F', '#2B2B30', '#212125', '#0B0B0D'),
    'v-khaki': ('#D2AE7C', '#BB9665', '#9D7B4F', '#634B2C'),
    'grey-shoe': ('#9EA2A5', '#868A8D', '#6F7376', '#3F4244'),
    'e-blazer': ('#34343A', '#28282D', '#1E1E22', '#09090B'),
    'e-shirt': ('#7A2F38', '#64262E', '#4F1E24', '#2A0F13'),
    'jeans': ('#4F6A8E', '#415A7A', '#344963', '#1C2839'),
    'k-tee': ('#C8C8C5', '#B9B9B6', '#A3A3A0', '#6A6A67'),
    'k-tee-d': ('#A3A3A0', '#8C8C89', '#777774', '#4B4B48'),
    'k-rib': ('#A8A8A4', '#9C9C98', '#8A8A86', '#5A5A57'),
    'k-long': ('#303034', '#252528', '#1C1C1F', '#09090A'),
    'k-cargo': ('#7C7870', '#6E6A62', '#5B5852', '#33312D'),
    'k-cargo-d': ('#6B6760', '#5B5852', '#4A4842', '#2A2925'),
    'k-bag': ('#2A2A2E', '#1F1F22', '#17171A', '#060607'),
    'k-bag-d': ('#3E3E44', '#333338', '#28282C', '#0C0C0F'),
    'neon': ('#CFE84E', '#BCD43E', '#A3B932', '#5E6C18'),
    'a-hood': ('#9CC3E2', '#84ACCD', '#6E95B5', '#3E5F7A'),
    'a-hood-d': ('#7FA6C6', '#6B90B0', '#567A98', '#2F4A63'),
    'a-jeans': ('#BCCBDA', '#A5B6C8', '#8DA0B3', '#5A6C7E'),
    'a-cord': ('#FAFAF4', '#E6E6DE', '#CCCDC5', '#8F918C'),
    'a-shoe': ('#2B2B2E', '#202023', '#171719', '#060608'),
    'a-stripe': ('#F6F6F0', '#E0E0D8', '#C6C7BF', '#8A8C86'),
    'a-sole': ('#EFEAD9', '#DCD6C3', '#C4BDA8', '#8A8470'),
    'shoe-kw': ('#2E2E30', '#222224', '#19191B', '#070708'),
    't-leather': ('#4B4548', '#2F2B2D', '#232022', '#0A090A'),
    't-tee': ('#9EA3A6', '#868B8E', '#6F7477', '#3E4244'),
    # Taha's beige/khaki polo, light grey trousers, dark beard, black watch
    't-polo': ('#C6B99A', '#B8AB8C', '#A0926F', '#5E5438'),
    't-polo-d': ('#A89C7F', '#948A6F', '#7E745B', '#4A4332'),
    't-pants': ('#C4C2BC', '#B1AFA9', '#9C9A94', '#63625D'),
    'b-tah': ('#55402F', '#463427', '#38291F', '#18110C'),
    # Taha's skin-fade on the sides and the back: dark skin under short hair
    't-fade': ('#A57A5C', '#8E684E', '#765640', '#46301F'),
    't-fade-d': ('#6A5045', '#584238', '#46342C', '#241A15'),
    'watch': ('#3A3A3E', '#26262A', '#1A1A1D', '#09090A'),
    'd-flan': ('#C08A3E', '#B07A2E', '#8E6124', '#4A3017'),
    'd-jeans': ('#5677A0', '#46658A', '#385272', '#1F2F45'),
    'd-shoe': ('#7A5638', '#62442C', '#4E3623', '#2A1C11'),
    # Pontarelli (owner's words, 2026-12-10): tan skin, long almost fully grey
    # hair in a low ponytail, a full salt-and-pepper beard (mostly grey), a
    # green-grey sweater and a dark lanyard.
    'skin-p': ('#E4B48A', '#D09E73', '#B3815A', '#7E5036'),
    'h-pon': ('#A19F9A', '#87847F', '#6C6A65', '#353431'),
    'h-pon-b': ('#DAD8D2', '#C2C0B9', '#A19E97', '#4D4B47'),
    'h-pon-w': ('#F0EEE8', '#E2E0DA', '#C9C7C0', '#5A5855'),
    'h-pon-bd': ('#97958F', '#7C7a74', '#625F5A', '#34332F'),
    'p-sweater': ('#9BA68E', '#87927A', '#707B64', '#3D4635'),
    'p-sweater-d': ('#87927A', '#707B64', '#5B664F', '#323A2B'),
    'p-pants': ('#55585E', '#44474D', '#35383D', '#16181B'),
    'p-shoe': ('#3E3A38', '#2E2B29', '#211F1D', '#0A0909'),
    'p-lanyard': ('#8A4F48', '#74403B', '#5C322E', '#2E1815'),
    'p-badge': ('#F4F2EA', '#E0DED5', '#C6C4BA', '#8A8984'),
    's-tee': ('#8DB3D3', '#779DBE', '#6386A5', '#36546E'),
    's-tee-d': ('#779DBE', '#6386A5', '#51718C', '#2C455A'),
    's-pants': ('#DDD0B2', '#C8BA9B', '#AE9F80', '#766A50'),
    'banana': ('#F2D33C', '#E2BE2A', '#C49F1E', '#6E5810'),
    # guest: neutral grey-blue
    'g-hair': ('#93A2B1', '#7A8896', '#626F7C', '#3C444C'),
    'g-cloth': ('#ADBDCB', '#93A6B6', '#788A99', '#4A5A67'),
    'g-pants': ('#788694', '#616E7B', '#4C5762', '#2C343B'),
    'g-shoe': ('#5A646D', '#464F57', '#353C43', '#1C2025'),
    # the whiteboard diagram, painted as decals in the mockup
    'ink-blue': ('#2F5FA8', '#2F5FA8', '#2F5FA8', '#2F5FA8'),
    'ink-red': ('#C2413B', '#C2413B', '#C2413B', '#C2413B'),
    'ink-dark': ('#2A2E33', '#2A2E33', '#2A2E33', '#2A2E33'),
}

# A second, darker tone for the same hair colour. The mockup paints hair
# strands and curls with the dark tone of the group; the exported meshes use
# these groups for the raised strand geometry (no image textures).
for _hair in ('h-lor', 'h-mat', 'h-chi', 'h-francesco', 'h-vla', 'h-eli', 'h-mar', 'h-and', 'b-and',
              'h-tah', 'h-des', 'h-des2', 'h-sav', 'h-pon', 'h-pon-b', 'g-hair'):
    _light, _mid, _dark, _outline = G[_hair]
    G[_hair + '-d'] = (_mid, _dark, _dark, _outline)

# Label plates: dark tag backgrounds, like the mockup's floating names.
G['tag-dark'] = ('#3A3F47', '#2B2F36', '#20242A', '#0E1013')
G['tag-plum'] = ('#6B3A78', '#5B3066', '#4A2653', '#2A1330')
G['blush'] = ('#F6C0B2', '#EFA393', '#D9877A', '#8A4A40')
# Modelled glasses frames (see glasses_wire_mesh). The mid tone is the frame
# colour; the pixel pass outlines a frame in its own darkest tone, so even the
# pale metals keep a dark line round the eyes. These groups export as
# `detail-glasses*` materials, so a rim thinner than an art pixel still wins
# its pixel at room scale, like the painted eyes.
# Lorenzo: thin round gold wire.
G['glasses'] = ('#C2A672', '#A88B58', '#85693F', '#4A3820')
# Chiara: big pale-gold wire, the champagne metal of her photo.
G['glasses-grey'] = ('#C2A27A', '#A68559', '#83663F', '#4A3A24')
# Marco: thin silver, near rimless; darker than any skin tone.
G['glasses-silver'] = ('#B4B0AB', '#9A9590', '#7C7873', '#46433F')
# Francesco: light champagne metal, wide rectangles.
G['glasses-francesco'] = ('#C1B193', '#A6967A', '#84765E', '#4A4234')
# De Sensi: dark-brown acetate, medium weight like his photo (a thick rim
# merged with the eye and beard into one dark patch at room size).
G['glasses-des'] = ('#4A372D', '#382820', '#271C16', '#0E0A08')
# Saverio: warm copper-brown rims.
G['glasses-warm'] = ('#9A7253', '#7E5A40', '#61442F', '#33231A')
# Taha: thin near-black rectangles.
# Dark tortoise acetate, warmer than the other dark frames.
G['glasses-tah'] = ('#5A4030', '#3E2A1E', '#2B1C13', '#120C08')
# Silicone nose pads and the lens glint: plain habbo materials, never detail,
# so they never win a room pixel over an eye.
G['glasses-pad'] = ('#ECE8E0', '#DCD6CB', '#C4BEB2', '#7E7970')
G['glint'] = ('#FFFFFF', '#F4F8FA', '#DCE6EA', '#9FB0B8')
GLASSES_DETAIL_GROUPS = {'glasses', 'glasses-grey', 'glasses-silver', 'glasses-francesco',
                         'glasses-des', 'glasses-warm', 'glasses-tah'}

# Hair groups get a `hair-` material prefix. The app's pixel pass reads it to
# paint the mockup's two-tone strand pattern on every hair pixel.
HAIR_GROUPS = {name for name in G if name.startswith('h-') or name in ('g-hair', 'b-and', 'b-and-s', 'b-and-j')}
G['skin-shine'] = ('#FBE6D2', '#F2D3B8', '#DDB08E', '#A06A4A')
