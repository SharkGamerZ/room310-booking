"""Pass 2 master object list (photos 1-16).  python3 -I master.py -> pass2/master.json

Each entry: key, label, class, person, seat/desk, node, photo item ids, position (m, centre; x east, y up, z south),
size (w along x, h, d along z, m), hex, source. Position 'pos' given = measured (scan/rays/landmarks);
otherwise the median of the listed items' scan picks (inv3d.json). Sizes are estimates unless marked.
"""
import json, os
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
P2 = os.path.join(HERE, '../../../design-shots/office-photos/2026-12-09/pass2')
INV = {r['id']: r for r in json.load(open(os.path.join(P2, 'inv3d.json')))}
F, S, O = 'FIXED', 'STATIC-DETAIL', 'OMIT'

def P(who): return 'PERSON-SPECIFIC'

# key, label, class, person, seat/desk, node, ids, pos or None, size [w,h,d], hex or None, note
M = [
# --- architecture
('wall-w', 'Dark red west wall', F, '', 'room', 'wall-w', ['p07-04', 'p11-01', 'p3-01', 'p5-01'], [0.0, 1.45, 1.9], [0.0, 2.9, 3.8], '#7a2b27', 'colour varies with the warm lamp light (#522622 shade .. #a94433 lit)'),
('wall-white', 'White walls north, east, south', F, '', 'room', 'wall-n / wall-e / wall-s', ['p14-02', 'p3-04'], None, None, '#e4e0dc', ''),
('ceiling', 'Suspended ceiling, 60 cm tiles, 2.9 m', F, '', 'room', '(none)', ['p5-02'], [3.0, 2.9, 1.9], [6.0, 0.0, 3.8], '#d9d5d0', 'lidar 2.9 m'),
('soffit', 'Ceiling step (soffit) along the door wall, cupboards run up to it', F, '', 'room', '(none)', ['p15-02'], [3.0, 2.69, 3.43], [6.0, 0.42, 0.75], '#d6d2cc', 'underside 2.48 (photo 15 scan pick, lidar 2.5); front edge z 3.05-3.2; AC unit not visible in any photo'),
('floor', 'Floor: light beige rectangular tiles, beige tile skirting', F, '', 'room', 'floor', ['p07-26', 'p11-34'], [3.0, 0.0, 1.9], [6.0, 0.0, 3.8], '#d6cdbd', 'tiles about 60 x 30 cm (photo 16)'),
('window', 'Window: white frame, 2 sashes, right sash opens inwards, lever handle on its left stile', F, '', 'north wall', '(none)', ['p11-03'], [3.0, 1.6, 0.0], [1.15, 1.57, 0.08], '#f2f0ec', 'x 2.43-3.58, sill 0.82, top 2.38-2.41 (photo 11 rays, lidar 1.18 / 0.8 / 2.4)'),
('window-sill', 'Window sill, light wood', F, '', 'north wall', '(none)', ['p11-04'], [3.0, 0.82, 0.05], [1.2, 0.03, 0.15], '#d9cfbf', 'object on the sill unidentified'),
('orange-bin', 'Orange bin: most likely the low round salmon-orange container on the window sill (photo 11), not on the floor', F, '', 'north wall', '(none)', ['p11-04'], [2.89, 0.87, 0.12], [0.2, 0.08, 0.2], '#bf877a', 'photo 11 ray hits the sill at x 2.90; lidar low top view x 2.78-3.0, z 0.02-0.25 matches the sill; no radiator; see Q'),
('cupb-w', 'Built-in cupboards west of the door: white, full height to the soffit, horizontal bar handles, locks', F, '', 'door wall', '(none)', ['p07-03', 'p09-28', 'p4-01'], [1.22, 1.24, 3.82], [2.45, 2.48, 0.04], '#eeebe7', 'front flush with z 3.80-3.85; same style as the east run (photo 9); door count not seen'),
('cupb-e', 'Built-in cupboards east of the door: 2 door pairs (doors ~0.53 m), bar handles at 1.21-1.27 m, locks at 1.12-1.15 m, end panel at the east wall', F, '', 'door wall', '(none)', ['p15-01', 'p14-01', 'p13-28', 'p11-35'], [4.78, 1.24, 3.82], [2.45, 2.48, 0.04], '#eeebe7', 'pairs centred x 4.26 and 5.33 (photo 15 scan picks)'),
('door', 'Glass door in a recess 1.15 w x 0.8 deep', F, '', 'door wall', 'floor-recess', [], [3.0, 1.02, 4.6], [0.9, 2.05, 0.04], '#c8d0d0', 'lidar; not seen in any photo'),
('glass-w', 'White glass board on the red wall, screws at the corners', F, '', 'west wall', '(none)', ['p07-05', 'p09-26', 'p10-18', 'p3-02', 'p5-03'], [0.01, 0.94, 2.1], [0.01, 0.44, 2.7], '#f4f2ef', 'top 1.16 (pass 1), bottom ~0.72; north end z ~0.75 (photo 10 landmark), south end near the coat rack ~3.4'),
('glass-n', 'White glass boards on the north wall (under the whiteboard and east of the window)', F, '', 'north wall', '(none)', ['p11-05', 'p15-04'], [3.0, 0.95, 0.01], [5.9, 0.45, 0.01], '#f4f2ef', 'top ~1.17-1.22, bottom ~0.72; break at the window'),
('glass-e', 'White glass boards on the east wall, 2 panels, joint at z ~1.8', F, '', 'east wall', '(none)', ['p12-02', 'p13-13', 'p15-03', 'p11-06'], [5.99, 0.96, 2.0], [0.01, 0.48, 2.8], '#f4f2ef', 'z ~0.6-3.4, top 1.17-1.22, bottom 0.72 (scan picks)'),
('whiteboard', 'Whiteboard, aluminium frame, magnets, 2 photo cards and a round sticker top right', F, '', 'north wall', 'whiteboard', ['p11-02', 'p3-03'], [1.23, 1.41, 0.02], [1.56, 1.02, 0.02], '#f5f5f3', 'x 0.45-2.01, y 0.90-1.92 (scan + photo 11 rays)'),
('pic-w', 'Small picture/sticker on the red wall above the glass board', S, '', 'west wall', '(none)', ['p09-27', 'p10-19'], [0.0, 1.2, 1.31], [0.0, 0.07, 0.05], '#644946', ''),
('pic-e', 'Small picture (icon) on the east wall at the glass board top', S, '', 'east wall', '(none)', ['p13-14', 'p15-05', 'p14-07'], [6.0, 1.21, 1.75], [0.0, 0.07, 0.05], '#5d3c28', ''),
('sockets-w', 'Two white wall sockets on the red wall under desk A west end', F, '', 'desk A', '(none)', ['p09-23'], [0.01, 0.46, 1.12], [0.0, 0.08, 0.2], '#f0ede8', 'other wall sockets hidden behind desks'),
('coat-rack', 'Floor-stand coat rack: grey pole, round grey base disc, white 6-arm top', F, '', 'SW corner', '(none)', ['p07-01', 'p4-02', 'p3-12', 'p09-29'], [0.66, 0.9, 3.48], [0.45, 1.8, 0.45], '#9c9c9a', 'base disc ~0.45 diameter; jackets on it are OMIT'),
# --- desks and furniture
('desk-A', 'Desk A 160x80, white top, grey metal legs', F, '', 'desk A', 'desk-A', ['p08-08', 'p09-12', 'p4-13'], [0.85, 0.75, 1.49], [1.6, 0.75, 0.78], '#f0ede8', 'scan'),
('desk-B', 'Desk B 160x80', F, '', 'desk B', 'desk-B', ['p07-08'], [0.85, 0.75, 2.31], [1.6, 0.75, 0.78], '#f0ede8', 'scan'),
('desk-C', 'Desk C 80x160 (vertical)', F, '', 'desk C', 'desk-C', ['p13-08', 'p16-18', 'p2-01'], [4.02, 0.75, 2.0], [0.8, 0.75, 1.6], '#f0ede8', 'about 0.10 m further south than the model'),
('desk-D', 'Desk D 160x80', F, '', 'desk D', 'desk-D', ['p14-21'], [5.21, 0.75, 1.59], [1.58, 0.75, 0.78], '#f0ede8', ''),
('desk-E', 'Desk E 160x80, grey leg at the east end', F, '', 'desk E', 'desk-E', ['p12-03', 'p11-14', 'p2-02'], [5.21, 0.75, 2.41], [1.58, 0.75, 0.78], '#f0ede8', ''),
('desk-legs', 'Desk legs: grey square-tube frame, one leg per corner, apron rail under the top', F, '', 'all desks', 'desk-kit', ['p08-08', 'p12-21', 'p16-18'], None, [0.05, 0.72, 0.05], '#a7a6a2', ''),
('grommet-C', 'Round cable grommets in desk C (2: west edge z ~1.38 and z ~2.6)', F, '', 'desk C', '(none)', ['p15-17', 'p16-17', 'p1-08', 'p2-03'], [3.74, 0.75, 1.38], [0.08, 0.0, 0.08], '#e8e4df', 'second grommet ~ (3.7, 2.62), white ring'),
('rack', 'Wooden Pi rack (plumjuice): pine box on casters, black 19-inch rails, top 0.76', F, '', 'passage N', 'plumjuice', ['p08-01', 'p09-01', 'p6-01', 'p4-10'], [1.78, 0.38, 1.14], [0.35, 0.76, 0.72], '#c9a874', 'measured pass 1: x 1.60-1.95, z 0.78-1.50'),
('pi-cluster', 'Raspberry Pi cluster: 10 boards, white/grey cases, blue fan HATs, blue/purple Ethernet, black switch', F, '', 'passage N', 'plumjuice', ['p09-01', 'p6-02', 'p6-03', 'p6-13'], None, [0.3, 0.45, 0.5], '#3b6fb0', 'inside the rack, front faces west'),
('dell-rack', 'Old Dell 4:3 monitor on the Pi rack, round base', F, '', 'passage N', '(none)', ['p09-02', 'p4-11', 'p6-04', 'p3-11'], [1.76, 0.95, 1.42], [0.38, 0.38, 0.18], '#2b2b2d', 'faces north-west'),
('ped-tree', 'Grey 3-drawer pedestal under the tree, stickers on the side', F, '', 'passage', 'tree-desk', ['p09-11', 'p3-08', 'p6-05'], [1.92, 0.28, 1.82], [0.55, 0.56, 0.43], '#a9a8a6', 'measured pass 1'),
('tree', 'Christmas tree ~1.0 m in a cream tube pot, blue/silver baubles, yellow Star of David topper (December only)', F, '', 'passage', 'tree-desk', ['p09-09', 'p10-02', 'p11-07', 'p3-05', 'p4-05'], [1.99, 1.09, 1.81], [0.65, 1.06, 0.65], '#3a4a2c', 'foliage top 1.62, topper to ~1.9 (pass 1)'),
('ped-printer', 'Grey 3-drawer pedestal under the printer', F, '', 'passage', 'printer', ['p3-07', 'p4-07'], [1.92, 0.28, 2.25], [0.55, 0.56, 0.44], '#a9a8a6', 'measured pass 1'),
('printer', 'Enclosed 3D printer (Bambu Lab, black, glass lid and door), top 1.09', F, '', 'passage', 'printer', ['p07-20', 'p10-01', 'p3-06', 'p4-06'], [1.93, 0.83, 2.25], [0.4, 0.53, 0.42], '#262528', ''),
('spool', 'Filament spool holder on the printer west side', F, '', 'passage', 'printer', ['p07-21'], [1.72, 0.92, 2.42], [0.06, 0.2, 0.2], '#2a2a2a', ''),
('box-printer', 'Tall cardboard box (BRT label), permanent, top 0.87', F, '', 'passage S', 'side-desk', ['p07-22', 'p3-09', 'p4-09'], [2.0, 0.44, 2.66], [0.49, 0.87, 0.35], '#c8a77c', 'measured pass 1'),
('box-nw', 'Tall flat cardboard box at the red wall, north end', S, '', 'NW corner', '(none)', ['p4-16'], [0.3, 0.38, 0.22], [0.4, 0.75, 0.12], '#a8865c', 'single view'),
('ped-n', 'Grey 3-drawer pedestal, north (drawers column)', F, '', 'drawers column', 'drawers', ['p16-02', 'p1-02'], [3.37, 0.29, 1.46], [0.5, 0.58, 0.57], '#b4b2ae', 'scan x 3.12-3.62, z 1.18-1.75'),
('poweredge', 'Dell PowerEdge T310 tower (empty case), north end, front faces west', F, '', 'drawers column', '(none)', ['p16-01', 'p1-05'], [3.33, 0.23, 1.0], [0.47, 0.45, 0.22], '#1f1f21', 'mostly hidden; north of the north pedestal (photos 1, 16)'),
('grecale', 'PC tower grecale (north, black mesh top, label tag)', F, '', 'drawers column', 'pc-grecale', ['p16-03', 'p1-03'], [3.37, 0.3, 1.88], [0.5, 0.6, 0.21], '#232224', 'no name labels (owner)'),
('maestrale', 'PC tower maestrale (south, black, white light strip on the front)', F, '', 'drawers column', 'pc-maestrale', ['p16-04', 'p1-04'], [3.37, 0.3, 2.1], [0.5, 0.6, 0.21], '#232224', ''),
('ped-s', 'Grey 3-drawer pedestal, south (drawers column)', F, '', 'drawers column', 'drawers', ['p16-07', 'p1-01'], [3.37, 0.29, 2.48], [0.5, 0.58, 0.56], '#b4b2ae', 'scan x 3.12-3.62, z 2.20-2.76'),
('benq', 'Old BenQ silver 4:3 monitor on the south pedestal, faces west', F, '', 'drawers column', '(none)', ['p13-01', 'p16-08', 'p15-15', 'p1-12'], [3.6, 0.78, 2.43], [0.1, 0.4, 0.38], '#c9c9c7', 'top edge triangulated at y 0.97 (photos 13/15/16, miss <= 2.4 cm); connected to grecale'),
('switch-towers', 'Network switch (black) on the towers', S, '', 'drawers column', '(none)', ['p13-03', 'p16-05', 'p1-15'], [3.58, 0.62, 1.98], [0.2, 0.04, 0.12], '#2c2c2c', ''),
('kbd-towers', 'Dell black keyboard on maestrale', S, '', 'drawers column', '(none)', ['p16-06', 'p13-04', 'p1-14'], [3.3, 0.61, 2.15], [0.15, 0.03, 0.45], '#1e1e20', ''),
('pencup', 'White 3D-printed pen cup with pens', S, '', 'drawers column', '(none)', ['p16-09', 'p13-05', 'p1-17'], [3.44, 0.65, 2.37], [0.08, 0.12, 0.08], '#f2efe9', ''),
('jar', 'Plant cutting in a glass jar', S, '', 'drawers column', '(none)', ['p16-10', 'p13-06', 'p1-18'], [3.4, 0.66, 2.39], [0.06, 0.16, 0.06], '#8a9a3f', ''),
('organiser', '3D-printed plant organiser: brown and green modules, succulents, small figurines', S, '', 'drawers column', '(none)', ['p16-11', 'p13-07', 'p1-19'], [3.38, 0.66, 2.58], [0.2, 0.08, 0.2], '#6b4a36', ''),
('figurine', 'Yellow figurine in a paper cup', S, '', 'drawers column', '(none)', ['p16-13', 'p1-20'], [3.24, 0.62, 2.3], [0.07, 0.09, 0.07], '#f0d040', ''),
('odd', 'Bare optical drive with a green 3D-printed part', S, '', 'drawers column', '(none)', ['p16-14', 'p1-21'], [3.18, 0.62, 2.47], [0.15, 0.04, 0.2], '#d8d6d2', ''),
('kraft', 'Small kraft box', S, '', 'drawers column', '(none)', ['p16-15', 'p1-22'], [3.17, 0.6, 2.67], [0.08, 0.03, 0.12], '#d2ad7c', ''),
('hippo', 'Hippo figurine and tiny display module', S, '', 'drawers column', '(none)', ['p16-16', 'p1-23'], [3.21, 0.61, 2.57], [0.05, 0.04, 0.03], '#7a7a80', ''),
('mouse-ped', 'Black mouse on the south pedestal', S, '', 'drawers column', '(none)', ['p16-12'], None, [0.06, 0.03, 0.1], '#2a2a2a', ''),
('laptop-marco', "Marco's laptop on the north pedestal (only when Marco is at seat 3)", P(''), 'Marco', 'seat 3', 'laptop-7?', ['p1-13'], [3.3, 0.6, 1.6], [0.35, 0.02, 0.25], '#262425', 'owner'),
# --- chairs (movable; positions as photographed)
('chair-1', 'Seat 1 chair: sled base (black tube loop) with arms, red seat and back', F, '', 'seat 1', 'chair-1', ['p09-24', 'p10-20'], None, [0.58, 1.0, 0.6], '#8e3b30', 'photo 09 shows the sled tube under the seat: matches the owner list (the earlier red-swivel note was wrong)'),
('chair-2', 'Seat 2 chair: red swivel, arms, black back shell', F, '', 'seat 2', 'chair-2', ['p08-14', 'p09-25', 'p3-18'], None, [0.62, 1.0, 0.62], '#8e3b30', ''),
('chair-3', 'Seat 3 chair: red swivel', F, '', 'seat 3', 'chair-3', ['p15-06', 'p1-09'], None, [0.62, 1.0, 0.62], '#8e3b30', ''),
('chair-4', 'Seat 4 chair: black mesh swivel', F, '', 'seat 4', 'chair-4', ['p15-07', 'p13-21'], None, [0.62, 1.05, 0.62], '#1c1c1c', ''),
('chair-5', 'Seat 5 chair: black mesh swivel', F, '', 'seat 5', 'chair-5', ['p15-08'], None, [0.62, 1.05, 0.62], '#1c1c1c', ''),
('chair-6', 'Seat 6 chair: red swivel, arms', F, '', 'seat 6', 'chair-6', ['p07-06'], [0.5, 0.45, 2.95], [0.62, 1.0, 0.62], '#8e3b30', ''),
('chair-7', 'Seat 7 chair: sled base, red seat and back, black back shell', F, '', 'seat 7', 'chair-7', ['p07-07', 'p3-17'], None, [0.55, 0.95, 0.6], '#8e3b30', ''),
('chair-8', 'Seat 8 chair: red swivel, black back shell', F, '', 'seat 8', 'chair-8', ['p15-11', 'p12-19', 'p16-19', 'p2-04'], None, [0.62, 1.0, 0.62], '#8e3b30', ''),
('chair-9', 'Seat 9 chair: sled base, red seat, black back shell', F, '', 'seat 9', 'chair-9', ['p12-18', 'p11-16'], None, [0.55, 0.95, 0.6], '#8e3b30', ''),
('chair-10', 'Seat 10 chair: black mesh swivel', F, '', 'seat 10', 'chair-10', ['p12-17', 'p11-17', 'p13-18', 'p15-09'], None, [0.62, 1.05, 0.62], '#1c1c1c', ''),
# --- monitors
('mon-1', 'Seat 1: LG black flat ultra-wide, faces north, on a labelled box', F, '', 'seat 1', 'monitor-1', ['p09-13', 'p10-07', 'p07-18', 'p3-15'], [0.5, 1.18, 1.73], [0.82, 0.38, 0.2], '#1e1d1f', 'about 0.2 m further south than the model (z 1.43-1.59)'),
('riser-1', 'Seat 1 monitor riser: cardboard box with white, black and red labels', F, '', 'seat 1', '(none)', ['p09-14', 'p10-06'], [0.55, 0.82, 1.7], [0.4, 0.14, 0.25], '#c9b48e', ''),
('mon-2', 'Seat 2: black curved ultra-wide, faces north', F, '', 'seat 2', 'monitor-2', ['p09-15', 'p07-19', 'p3-16'], [1.2, 1.05, 1.73], [0.82, 0.38, 0.2], '#1a1618', ''),
('mon-3', 'Seat 3: black curved monitor on desk C, faces north', F, '', 'seat 3', 'monitor-3', ['p13-09', 'p1-10'], [3.73, 1.0, 1.97], [0.7, 0.36, 0.2], '#1e1e20', 'model z 1.43-1.59 is too far north'),
('mon-4', 'Seat 4: LG flat ultra-wide, faces north', F, '', 'seat 4', 'monitor-4', ['p14-05', 'p11-21'], [4.82, 1.12, 1.93], [0.82, 0.38, 0.2], '#151517', 'back to back with seat 9 area'),
('mon-5', 'Seat 5: HP curved monitor on the NZXT box, faces north', F, '', 'seat 5', 'monitor-5', ['p14-03'], [5.62, 1.13, 1.9], [0.7, 0.36, 0.2], '#242324', ''),
('riser-5', 'Seat 5 monitor riser: NZXT purple box', F, '', 'seat 5', '(none)', ['p14-04', 'p11-23', 'p12-05'], [5.67, 0.79, 1.94], [0.45, 0.13, 0.25], '#49386b', 'centre triangulated from photos 11/12/14 (miss <= 4 cm); visible behind the seat-10 monitor'),
('mon-6', 'Seat 6: curved ultra-wide, silver back (Dell), faces south', F, '', 'seat 6', 'monitor-6', ['p10-15', 'p3-14', 'p5-07', 'p07-09'], [0.4, 0.98, 2.0], [0.82, 0.38, 0.2], '#b9b9b7', 'model z 2.21-2.37 is too far south'),
('mon-7', 'Seat 7: black flat 24-inch monitor, round base, faces south', F, '', 'seat 7', '(none)', ['p07-17', 'p10-16'], [1.52, 1.1, 2.22], [0.55, 0.4, 0.18], '#1d1c22', 'missing in the model'),
('mon-8', 'Seat 8: black curved ultra-wide, faces south', F, '', 'seat 8', 'monitor-8', ['p11-19', 'p2-06', 'p13-10'], [4.0, 0.98, 2.2], [0.82, 0.38, 0.2], '#19191b', ''),
('mon-10', 'Seat 10: black curved ultra-wide, faces south', F, '', 'seat 10', 'monitor-10', ['p11-20', 'p12-04'], [5.39, 1.03, 1.93], [0.82, 0.38, 0.2], '#272622', 'seat 9: no monitor (model has monitor-9)'),
# --- lamps
('lamp-E', 'White clamp desk lamp, clamped at the desk E east end, head over the desk', F, '', 'desk E east end', '(none)', ['p12-01', 'p13-12', 'p15-13', 'p11-24', 'p2-11'], [5.66, 1.29, 2.38], [0.15, 0.55, 0.15], '#f2f0ec', 'shade centre triangulated from photos 11/12/13/15 (ray miss <= 4.5 cm); clamp at the east end x ~5.95'),
('lamp-AB', 'Black clamp desk lamp on the desk A/B joint, west part', F, '', 'desk A/B', '(none)', ['p10-08', 'p07-25'], [0.55, 1.1, 1.9], [0.15, 0.45, 0.15], '#1e1e1e', 'position approximate (photo 10, warm glow in photo 07)'),
# --- power
('strip-floor', 'Floor power strip, white, by the rack and desk A leg', S, '', 'desk A NE', '(none)', ['p08-12'], [1.55, 0.02, 0.95], [0.3, 0.04, 0.06], '#ecebe7', 'position approximate'),
('strip-desk', 'White power strip in the desk A/B joint', S, '', 'desk A/B', '(none)', ['p10-05'], [1.0, 0.72, 1.9], [0.3, 0.04, 0.06], '#ecebe7', ''),
('hub-DE', 'Orange USB hubs, clips and small toys at the D/E and C/E joints', S, '', 'desks D/E', '(none)', ['p11-33', 'p12-16', 'p14-20'], [4.87, 0.77, 1.97], [0.3, 0.05, 0.12], '#e06a20', ''),
# --- desk items desk A
('mat-andrea', "Andrea's dragon mouse mat (follows Andrea)", P(''), 'Andrea', 'seat 2', '(none)', ['p08-09', 'p09-20', 'p4-22'], [1.18, 0.75, 1.3], [0.9, 0.003, 0.4], '#1c1c1c', 'black with orange/blue flames'),
('kbd-2', 'Grey compact keyboard with one orange key', S, '', 'seat 2', '(none)', ['p08-10', 'p09-21'], [0.93, 0.76, 1.45], [0.32, 0.03, 0.11], '#8a8a8c', ''),
('laptop-2', 'Laptop with green-lit keyboard on desk A, used by the person at seat 2', P(''), 'Andrea? (Q2)', 'seat 2', '(none)', ['p4-21'], [1.22, 0.85, 1.4], [0.36, 0.25, 0.25], '#3c3848', 'whose? see Q2'),
('kbd-1', 'Black compact keyboard and vertical mouse', S, '', 'seat 1', '(none)', ['p09-19'], [0.3, 0.76, 1.45], [0.3, 0.03, 0.12], '#2a2a2c', ''),
('bottles-1', 'Water bottles (plastic, green caps)', S, '', 'seat 1', '(none)', ['p09-18', 'p4-23'], [0.2, 0.87, 1.55], [0.2, 0.25, 0.08], '#9fc8b0', ''),
# --- Pi rack top
('kbd-rack', 'Black keyboard on the rack top', S, '', 'rack', '(none)', ['p09-03', 'p08-05', 'p4-17', 'p6-07'], [1.76, 0.77, 1.12], [0.15, 0.03, 0.45], '#2a2a2c', ''),
('mouse-rack', 'Black mouse on the rack top', S, '', 'rack', '(none)', ['p09-05', 'p08-07', 'p6-08'], None, [0.06, 0.03, 0.1], '#2a2a2a', ''),
('giotto', 'Giotto chalk boxes (blue/white)', S, '', 'rack', '(none)', ['p09-04', 'p08-06', 'p4-19', 'p6-09'], None, [0.1, 0.05, 0.14], '#2e6fc0', ''),
('crab', 'Horseshoe-crab 3D print (brown)', S, '', 'rack', '(none)', ['p09-06', 'p4-20', 'p6-10'], [1.78, 0.77, 1.42], [0.08, 0.02, 0.1], '#9a5a36', ''),
('headphones', 'Headphones on the rack top', S, '', 'rack', '(none)', ['p4-18'], [1.84, 0.8, 0.98], [0.18, 0.08, 0.16], '#242329', 'pass 1 only'),
('stickers-rack', 'Stickers on the rack: arm, Rocky Linux, slurm (front top), cerebras, round purple, robot (sides)', S, '', 'rack', 'plumjuice', ['p09-07', 'p09-08', 'p08-02', 'p08-03', 'p6-11', 'p6-12'], None, None, '#eed8c1', ''),
# --- passage items
('shark', 'Orange shark 3D print on the printer', S, '', 'printer', '(none)', ['p4-24', 'p3-21'], [1.9, 1.12, 2.37], [0.15, 0.06, 0.06], '#e34802', ''),
('red-bottle', 'Red 3D-printed bottle at the desk A/B east end, next to the tree', S, '', 'desks A/B east end', '(none)', ['p10-03', 'p09-10', 'p07-24'], [1.45, 0.85, 1.98], [0.07, 0.2, 0.07], '#c8423a', 'top triangulated from photos 07/09/10 at (1.43, 0.95, 1.98), miss <= 11 cm'),
('angel', 'Green pen holder, cream angel figurine, small wooden figure on the tree pedestal', S, '', 'tree pedestal', '(none)', ['p4-25', 'p3-23', 'p3-24', 'p10-04'], [2.0, 0.62, 1.95], [0.1, 0.12, 0.1], '#29674d', ''),
('prints-box', '3D prints and papers on the cardboard box (yellow, orange)', S, '', 'box', '(none)', ['p07-23'], [2.0, 0.9, 2.62], [0.3, 0.06, 0.25], '#fedf51', ''),
('stickers-ped', 'Stickers on the tree pedestal side (Jamaica and others)', S, '', 'tree pedestal', 'tree-desk', ['p6-15'], None, None, '#d9c7b5', ''),
# --- desk B
('laptop-6', 'Open laptop (green-lit keyboard), desk B west end, wooden stand next to it', P(''), '? (Q2)', 'seat 6', 'laptop-7', ['p07-11', 'p10-09', 'p3-20', 'p5-08'], [0.18, 0.85, 2.3], [0.36, 0.25, 0.25], '#4e5160', 'whose? see Q (model laptop-7 is at x 1.09-1.41)'),
('stand-6', 'Wooden phone/tablet stand', S, '', 'seat 6', '(none)', ['p07-12', 'p10-10'], [0.1, 0.8, 2.5], [0.06, 0.1, 0.08], '#816559', ''),
('kbd-6', 'Grey compact keyboard with orange keys, vertical mouse', S, '', 'seat 6', '(none)', ['p07-13', 'p10-11', 'p07-14'], [0.62, 0.76, 2.29], [0.3, 0.03, 0.11], '#9e9a97', ''),
('bottle-6', 'Blue steel water bottle', S, '', 'seat 6/7', '(none)', ['p07-15', 'p10-13'], [0.92, 0.87, 2.3], [0.08, 0.27, 0.08], '#2e5c78', ''),
('prints-6', 'Green 3D-printed parts on desk B', S, '', 'seat 6/7', '(none)', ['p07-16', 'p10-14'], [0.87, 0.76, 2.27], [0.12, 0.02, 0.05], '#3a9a5a', ''),
# --- desk C
('pad-marco', "Marco's desk pad + mouse (follows Marco)", P(''), 'Marco', 'seat 3', '(none)', ['p1-16'], [3.7, 0.75, 1.4], [0.4, 0.003, 0.3], '#8b8f95', 'owner'),
('loq-chiara', "Chiara's LOQ laptop (follows Chiara)", P(''), 'Chiara', 'desk C south', '(none)', ['p2-14'], [4.28, 0.76, 2.46], [0.36, 0.03, 0.25], '#443f3c', 'owner'),
('kbd-8', 'Black compact keyboard, seat 8', S, '', 'seat 8', '(none)', ['p11-32', 'p13-26'], [4.24, 0.76, 2.54], [0.3, 0.03, 0.11], '#2a2a2c', ''),
('fourarm', 'Brown 3D-printed four-arm part', S, '', 'desk C', '(none)', ['p2-21'], None, [0.1, 0.03, 0.1], '#6a3a20', ''),
# --- desk D
('kbd-4', 'Cream/purple keyboard and vertical mouse, seat 4', S, '', 'seat 4', '(none)', ['p14-11', 'p14-12', 'p13-23'], [4.9, 0.76, 1.5], [0.38, 0.04, 0.14], '#d8cdb8', ''),
('kbd-5', 'Cream/yellow/red compact keyboard, seat 5', S, '', 'seat 5', '(none)', ['p14-10', 'p13-22'], [5.8, 0.76, 1.46], [0.3, 0.04, 0.11], '#e8dcc8', ''),
('bottles-4', 'Purple steel bottle, white bottle and cream mug, seat 4', S, '', 'seat 4', '(none)', ['p14-13', 'p14-14', 'p13-24'], [5.0, 0.86, 1.82], [0.2, 0.25, 0.08], '#a88fd0', ''),
('steel-bottle', 'Steel bottle with cork at the desk D east end', S, '', 'seat 5', '(none)', ['p14-08', 'p13-15'], [5.93, 0.88, 1.64], [0.07, 0.26, 0.07], '#a9a9a6', ''),
('prints-5', 'Green 3D-printed parts at the desk D east end', S, '', 'seat 5', '(none)', ['p14-09'], [5.9, 0.77, 1.47], [0.12, 0.03, 0.04], '#2e8a50', ''),
('figure-5', 'Brown figurine and yellow toy by the NZXT box', S, '', 'seat 5', '(none)', ['p14-19'], [5.51, 0.78, 1.94], [0.06, 0.06, 0.06], '#6a4a30', ''),
# --- desk E
('kbd-10', 'Black compact keyboard and vertical mouse, seat 10', S, '', 'seat 10', '(none)', ['p12-13', 'p12-12', 'p11-30'], [5.45, 0.76, 2.31], [0.3, 0.03, 0.11], '#2a2a2c', ''),
('calendar', 'Red star-chart desk calendar (planisphere)', S, '', 'desk E east', '(none)', ['p12-07', 'p11-25', 'p2-17'], [5.89, 0.84, 2.22], [0.15, 0.15, 0.06], '#d23a3a', 'triangulated (photos 11/12/13, miss <= 3 cm)'),
('books', 'Books (Computer Networks) and small toys', S, '', 'desk E east', '(none)', ['p12-08', 'p11-26', 'p2-18'], [5.95, 0.79, 2.46], [0.2, 0.06, 0.25], '#3a3a40', ''),
('bottle-E', 'Black water bottle at the desk E east end', S, '', 'desk E east', '(none)', ['p12-09', 'p11-27', 'p2-19'], [5.96, 0.87, 2.6], [0.08, 0.25, 0.08], '#171619', ''),
('gear', 'Green 3D-printed gear', S, '', 'desk E', '(none)', ['p12-11', 'p11-28', 'p2-20'], [5.74, 0.76, 2.25], [0.1, 0.02, 0.1], '#2e8a50', ''),
('ball', 'Red/blue juggling ball', S, '', 'desk E', '(none)', ['p12-10', 'p11-29'], [5.78, 0.78, 2.53], [0.06, 0.06, 0.06], '#b03a30', ''),
('top', 'Green spinning top', S, '', 'desk E', '(none)', ['p12-14', 'p11-31', 'p13-27'], [5.05, 0.77, 2.47], [0.05, 0.05, 0.05], '#7ab040', ''),
('purple-bottle', 'Purple bottle at the D/E joint', S, '', 'desk E', '(none)', ['p12-20'], [4.84, 0.86, 1.95], [0.07, 0.22, 0.07], '#8a6ab0', ''),
# --- omitted
('omit', 'People, jackets, backpacks, food, plastic bags, papers, notebooks, loose cables', O, '', 'everywhere', '(none)', ['p07-02', 'p08-11', 'p08-13', 'p09-22', 'p09-30', 'p12-15', 'p13-25', 'p14-15', 'p14-16', 'p14-17', 'p16-20'], None, None, None, ''),
]


def main():
    out = []
    for key, label, cls, who, seat, node, ids, pos, size, hx, note in M:
        pts = [INV[i]['xyz'] for i in ids if i in INV and 'xyz' in INV[i]]
        src = 'measured' if pos else ('scan picks, %d views' % len(pts) if pts else 'none')
        if pos is None and pts and cls != 'OMIT' and key not in ('wall-white', 'desk-legs', 'stickers-rack', 'stickers-ped'):
            pos = [round(float(v), 2) for v in np.median(np.array(pts), 0)]
        photos = sorted({INV[i]['photo'] for i in ids if i in INV}, key=lambda s: int(s))
        if hx is None and ids and ids[0] in INV: hx = INV[ids[0]]['hex']
        out.append(dict(key=key, label=label, cls=cls, person=who, seat=seat, node=node, items=ids, photos=photos,
                        pos=pos, size=size, hex=hx, source=src, note=note))
    json.dump(out, open(os.path.join(P2, 'master.json'), 'w'), indent=1)
    print(len(out), 'master objects')


if __name__ == '__main__':
    main()
