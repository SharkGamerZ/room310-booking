"""Drawing the display with pygame. Nothing here talks to the network or the clock.

The room is pre-rendered art (scripts/tv-pi): a background per hour, the people on their seats as
cut-out sprites, and two visitors in 8 headings. The room takes the whole monitor, on a deep red
wallpaper, as large as it goes; two tabs sit over the empty corners: the clock (top right) and the
day table (bottom left). Everything, tabs included, is drawn into one picture (`Scene.base`), so a
walking visitor is redrawn from it and never erases a tab. The caller decides when to rebuild it
(a minute, an hour, new data) and flips the display.

Sizes are in units of u (1 u = 1/1024 of the width or 1/768 of the height, whichever is smaller),
so 1024x768, 1280x1024 and 1920x1080 all fit.
"""
import math
import os
from dataclasses import dataclass
from typing import Dict, List, Optional, Sequence, Tuple

import pygame

from . import anim
from .anim import IdleTrack
from .layout import Layout
from .walk import Pose

# The Sapienza palette of src/app.css (plain screens) and the deeper chrome of the two tabs.
PAGE = (237, 232, 225)
SURFACE = (255, 253, 250)
INK = (36, 31, 32)
MUTED = (95, 87, 80)
ACCENT = (130, 36, 51)
ON_ACCENT = (255, 255, 255)
SUCCESS = (34, 97, 73)
DANGER = (179, 50, 29)
STAGE = (199, 201, 195)  # the art's own edge colour (layout.edge says the same)
CHIP = (34, 20, 22, 255)  # opaque: whatever animates under a name never shows through it

OUT = (44, 16, 22)  # outline of a tab
TITLE = ACCENT
TITLE_HI = (172, 66, 82)
TITLE_LO = (92, 22, 34)
BODY = (255, 251, 244)
BODY_LINE = (234, 218, 202)
BODY_SHADE = (240, 226, 210)
TAB_INK = (40, 28, 30)
TAB_MUTED = (112, 88, 84)
CELL_OFF = (238, 226, 210)
BAND = (255, 206, 104, 190)
NOW_FILL = (226, 62, 86)
WALL = (56, 17, 28)
WALL_LINES = (65, 21, 34)

# How large the room is drawn: 1.0 is the old 646 x 560 art picture 1:1 at 1024x768, and the whole
# thing scales with u. 1.40 puts the room at about 95 % of the height of the screen.
ROOM_SCALE = 1.40
# A walker is hidden by a surface that stands at least this much nearer the camera (metres).
OCCLUDE_MARGIN = 0.12
# Light of the screens outside office hours: the room picture of the matching hour, multiplied by this.
DIM_NIGHT = (112, 120, 160)
DIM_DAY = (178, 176, 190)
# The day table shows at most this many lines; more people are summed up under it.
MAX_ROWS = 10

# Table geometry, in u.
HEAT = dict(name_w=108, name_size=20, cell_w=13, cell_h=19, gx=2, gy=3, axis=22, axis_size=16)


@dataclass
class View:
    """Everything one screen shows."""

    date: str
    hour: int  # the hour of the light: the office hour on a day screen, the real hour on a closed one
    clock: str  # "10:42"
    long_date: str
    roster: Sequence[dict]  # the stretches the table lists
    present: Sequence[dict]  # who is in now, by seat (empty on a closed screen)
    free: int
    events: Sequence[dict] = ()  # unused by the layout (kept so old callers still build a View)
    offline: bool = False
    december: bool = False
    title: str = "WHO IS IN TODAY"
    pill: str = ""  # right of the table's title bar; "" shows the free seat count
    ribbon: str = ""  # closed screens: why, under the clock
    dim: Optional[Tuple[int, int, int]] = None  # closed screens: multiply the picture by this colour
    first_hour: int = 7  # the columns of the table: first_hour .. end_hour - 1
    end_hour: int = 19
    show_now: bool = True
    light: float = 0.0  # the hour of the light with the minutes as a fraction (0: use `hour`): the picture mixes two hours


@dataclass
class Metrics:
    width: int
    height: int
    u: float
    k: float  # art scale: screen pixels per art pixel
    art_w: int
    art_h: int
    art_x: int  # art origin on the screen (can be negative: the picture has margins)
    art_y: int
    panel: pygame.Rect  # the whole screen
    box: pygame.Rect  # the room's rectangle on the screen

    @classmethod
    def compute(
        cls, width: int, height: int, art_size: Tuple[int, int], bbox: Optional[pygame.Rect] = None, art_scale: float = 1.0
    ) -> "Metrics":
        """`bbox` is the room inside the art picture (everything that is not the stage colour);
        `art_scale` is the render scale of the art (2: the picture is twice the size of the old 646 x 560 one)."""
        u = min(width / 1024, height / 768)
        if bbox is None:
            bbox = pygame.Rect(0, 0, *art_size)
        k = ROOM_SCALE * u / art_scale
        k = min(k, height / bbox.h, width / bbox.w)
        # An art pixel is 2 art units: at k = 1 the picture is shown without any scaling (pixel-perfect).
        if 0.94 <= k <= 1.06 and bbox.h <= height and bbox.w <= width:
            k = 1.0
        # Right-aligned on a 4:3 or 5:4 screen (the room fills the width); more to the middle on a wide one.
        ax = 1.0 if width / height <= 1.45 else 0.78
        ox = round((width - bbox.w * k) * ax)
        oy = 0
        art_x, art_y = round(ox - bbox.x * k), round(oy - bbox.y * k)
        box = pygame.Rect(ox, oy, round(bbox.w * k), round(bbox.h * k))
        return cls(
            width, height, u, k, round(art_size[0] * k), round(art_size[1] * k), art_x, art_y,
            pygame.Rect(0, 0, width, height), box,
        )


class Fonts:
    """Bold fonts at the sizes of the day screen; one file, a few sizes, kept for good."""

    def __init__(self, u: float):
        self.u = u
        if not pygame.font.get_init():
            pygame.font.init()
        self._path = pygame.font.match_font(["liberationsans", "dejavusans", "notosans", "arial"], bold=True)
        self._cache: Dict[int, pygame.font.Font] = {}

    def get(self, size_u: float) -> pygame.font.Font:
        size = max(8, round(size_u * self.u))
        font = self._cache.get(size)
        if font is None:
            font = pygame.font.Font(self._path, size)
            self._cache[size] = font
        return font

    def fit(self, text: str, size_u: float, max_width: int) -> pygame.font.Font:
        """The font of `size_u` (or the largest smaller one) that sets `text` within `max_width`."""
        size = size_u
        while size > 8:
            font = self.get(size)
            if font.size(text)[0] <= max_width:
                return font
            size -= 1
        return self.get(8)


class TextCache:
    def __init__(self) -> None:
        self._cache: Dict[tuple, pygame.Surface] = {}

    def get(self, font: pygame.font.Font, text: str, color: Tuple[int, ...]) -> pygame.Surface:
        key = (id(font), text, tuple(color[:3]))
        surface = self._cache.get(key)
        if surface is None:
            if len(self._cache) > 240:
                self._cache.clear()
            surface = font.render(text, True, tuple(color[:3]))
            self._cache[key] = surface
        return surface


def crisp(surface: pygame.Surface, size: Tuple[int, int]) -> pygame.Surface:
    """Scale pixel art by a non-integer factor: double it with nearest neighbour first when growing, then
    filter. Much sharper than filtering the original."""
    w, h = surface.get_size()
    tw, th = size
    if (tw, th) == (w, h):
        return surface
    if tw > w and surface.get_bitsize() >= 24:
        surface = pygame.transform.scale(surface, (w * 2, h * 2))
    return pygame.transform.smoothscale(surface, size)


class Sheet:
    """A picture kept as an 8-bit palette surface (index 0 is transparent). Tinting for the light of
    the hour only changes the palette, so a sheet costs a few hundred KB however many frames it holds.
    When the art is scaled, frames are cut out, scaled and kept in a small cache."""

    MAX_COPIES = 48

    def __init__(self, path: str, k: float):
        self.image = pygame.image.load(path)
        self.original = [tuple(c)[:3] for c in self.image.get_palette()]
        self.k = k
        self.tint_key: Optional[tuple] = None
        self._copies: Dict[tuple, pygame.Surface] = {}

    def tint(self, hour, tint: Tuple[float, float, float]) -> None:
        if self.tint_key == (hour, tint):
            return
        self.tint_key = (hour, tint)
        self.image.set_palette(
            [(min(255, round(c[0] * tint[0])), min(255, round(c[1] * tint[1])), min(255, round(c[2] * tint[2]))) for c in self.original]
        )
        self._copies.clear()

    def frame(self, rect) -> pygame.Surface:
        x, y, w, h = rect
        if self.k == 1.0:
            return self.image.subsurface((x, y, w, h))
        key = (x, y, w, h)
        found = self._copies.get(key)
        if found is None:
            if len(self._copies) >= self.MAX_COPIES:
                self._copies.clear()
            piece = pygame.Surface((w, h), pygame.SRCALPHA)
            piece.blit(self.image, (0, 0), (x, y, w, h))
            found = crisp(piece, (max(1, round(w * self.k)), max(1, round(h * self.k))))
            self._copies[key] = found
        return found


@dataclass
class Placed:
    """A seated person on the screen: where, how deep (draw order), the surface and what they are doing now."""

    seat: int
    rect: pygame.Rect
    surface: pygame.Surface
    depth: float
    name: str = ""
    art: str = "guest"  # the art key (the atlas the sprite comes from)
    track: Optional[IdleTrack] = None
    body: str = "rest"
    screen: int = 0
    chip: Optional[pygame.Surface] = None
    chip_rect: Optional[pygame.Rect] = None


def _merge(rects: Sequence[pygame.Rect]) -> List[pygame.Rect]:
    """The same area as fewer rectangles: overlapping ones are joined."""
    merged = [pygame.Rect(r) for r in rects if r.width > 0 and r.height > 0]
    again = True
    while again and len(merged) > 1:
        again = False
        for i, a in enumerate(merged):
            hit = next((j for j in range(i + 1, len(merged)) if a.colliderect(merged[j])), None)
            if hit is not None:
                merged[i] = a.union(merged[hit])
                del merged[hit]
                again = True
                break
    return merged


FLAKE = (250, 252, 255)
FLAKE_SHADE = (170, 192, 222)


class Ambient:
    """December's own life, drawn over the room: snow falling past the window and the tree lights twinkling.

    Nothing here is art: a few small rectangles at positions the art's camera map gives. `tick` says which
    areas changed (the snow steps 6 times a second, the lights 2.5 times); `draw` paints what is in the
    clip rectangle of the surface."""

    def __init__(self, scene: "Scene"):
        self.scene = scene
        layout = scene.layout
        k = scene.m.k
        self.active = False
        self.snow_step = -1
        self.twinkle_step = -1
        ex = layout.data["project"]["ex"]
        ey = layout.data["project"]["ey"]
        self.flake_w = max(2, round(anim.FLAKE_W * abs(ex[0]) * k))
        self.flake_h = max(2, round(anim.FLAKE_H * abs(ey[1]) * k * 0.7))
        self.light_size = max(2, round(anim.LIGHT_SIZE * abs(ex[0]) * k))
        corners = []
        for x, y in ((anim.SNOW_X0, anim.SNOW_Y0), (anim.SNOW_X1, anim.SNOW_Y0), (anim.SNOW_X0, anim.SNOW_Y1), (anim.SNOW_X1, anim.SNOW_Y1)):
            corners.append(scene.to_panel(*layout.project(x, y, anim.SNOW_Z)))
        left, top = min(c[0] for c in corners), min(c[1] for c in corners)
        right, bottom = max(c[0] for c in corners), max(c[1] for c in corners)
        pad = self.flake_w + 2
        self.snow_rect = pygame.Rect(round(left) - pad, round(top) - pad, round(right - left) + 2 * pad, round(bottom - top) + 2 * pad)
        self.lights: List[Tuple[int, int, int]] = []
        if layout.tree:
            for index, (ax, ay) in enumerate(layout.tree["lights"]):
                if anim.tree_light_faces_camera(index):
                    x, y = scene.to_panel(ax, ay)
                    self.lights.append((index, round(x), round(y)))
        if self.lights:
            xs = [p[1] for p in self.lights]
            ys = [p[2] for p in self.lights]
            pad = self.light_size + 2
            self.tree_rect = pygame.Rect(min(xs) - pad, min(ys) - pad, max(xs) - min(xs) + 2 * pad, max(ys) - min(ys) + 2 * pad)
        else:
            self.tree_rect = pygame.Rect(0, 0, 0, 0)

    def configure(self, december: bool) -> None:
        self.active = bool(december and self.scene.animated and self.lights)
        self.snow_step = self.twinkle_step = -1

    def settle(self, t: float) -> None:
        """After a full paint: what is on screen now, so the next tick does not repaint it at once."""
        if not self.active:
            return
        self.snow_step = anim.snow_step(t)
        self.twinkle_step = anim.twinkle_step(t)

    def rects(self) -> List[pygame.Rect]:
        return [self.snow_rect, self.tree_rect] if self.active else []

    def tick(self, t: float) -> List[pygame.Rect]:
        """The areas that changed since the last tick."""
        if not self.active:
            return []
        out: List[pygame.Rect] = []
        snow, twinkle = anim.snow_step(t), anim.twinkle_step(t)
        if snow != self.snow_step:
            self.snow_step = snow
            out.append(self.snow_rect)
        if twinkle != self.twinkle_step:
            self.twinkle_step = twinkle
            out.append(self.tree_rect)
        return out

    def next_due(self, t: float) -> Optional[float]:
        """Seconds until the next step of the snow or of the lights."""
        if not self.active:
            return None
        snow = (self.snow_step + 1) * anim.SNOW_MS / 1000.0 - t
        twinkle = (self.twinkle_step + 1) * anim.TWINKLE_MS / 1000.0 - t
        return max(0.001, min(snow, twinkle))

    def draw(self, surface: pygame.Surface, hour: float) -> None:
        if not self.active:
            return
        clip = surface.get_clip()
        if clip.colliderect(self.snow_rect):
            seconds = max(0, self.snow_step) * anim.SNOW_MS / 1000.0
            layout = self.scene.layout
            for index in range(anim.FLAKES):
                x, y = anim.flake_position(index, seconds)
                px, py = self.scene.to_panel(*layout.project(x, y, anim.SNOW_Z))
                px, py = round(px), round(py)
                surface.fill(FLAKE_SHADE, (px + 1, py + 1, self.flake_w, self.flake_h))
                surface.fill(FLAKE, (px, py, self.flake_w, self.flake_h))
        if clip.colliderect(self.tree_rect):
            seconds = max(0, self.twinkle_step) * anim.TWINKLE_MS / 1000.0
            glow = anim.glow_at(hour)
            size = self.light_size
            for index, x, y in self.lights:
                on = anim.light_is_on(index, seconds)
                level = (1.0 if on else 0.28) * (0.55 + 0.45 * glow)
                red, green, blue = anim.LIGHT_COLOURS[index % len(anim.LIGHT_COLOURS)]
                colour = (round(red * level), round(green * level), round(blue * level))
                surface.fill(colour, (x - size // 2, y - size // 2, size, size))
                if on and glow > 0.3 and size >= 3:
                    surface.fill((255, 255, 235), (x - size // 2 + 1, y - size // 2 + 1, size - 2, size - 2))


class Scene:
    """The room picture and the tabs over it, all scaled to the screen once.

    Layers: `back` is the bare room (wallpaper, the room in the light of the hour, the tree, the dim of
    a closed screen); `base` is `back` plus the seated people, their name chips and the two tabs: what
    the screen shows when nothing else moves. People who move (idle loops) redraw their own rectangle of
    `base`; the snow, the tree lights and the walking visitors are drawn over `base` on the screen."""

    def __init__(self, art_dir: str, layout: Layout, size: Tuple[int, int], animated: bool = True):
        self.art_dir = art_dir
        self.layout = layout
        self.size = size
        self.animated = animated
        self.room_box, self._room_art_mask = self._measure_room()
        self.m = Metrics.compute(size[0], size[1], (layout.width, layout.height), self.room_box, layout.scale)
        self.fonts = Fonts(self.m.u)
        self.text = TextCache()
        self._bg: Dict[int, pygame.Surface] = {}
        self._sheets: Dict[str, Sheet] = {}
        self._occ: Optional[pygame.Surface] = None
        self.placed: List[Placed] = []
        self.base = pygame.Surface(size)
        self.base_hour = -1
        self.hour = 12.0  # the light of the picture, hours with the minutes as a fraction
        self._december = False
        self._dim: Optional[Tuple[int, int, int]] = None
        self._last_rects: List[pygame.Rect] = []
        self._canvas: Optional[pygame.Surface] = None
        self._composites: Dict[tuple, pygame.Surface] = {}
        self._chips: Dict[str, pygame.Surface] = {}
        self._frame_diffs: Dict[tuple, Optional[pygame.Rect]] = {}
        self._tabs: List[Tuple[pygame.Rect, pygame.Surface]] = []
        self._room_mask_screen = self._art_mask_on_screen()
        self.ui = Ui(self)
        self.ambient = Ambient(self)

    # ---- the room's outline -------------------------------------------------------------------
    def _measure_room(self) -> Tuple[pygame.Rect, pygame.mask.Mask]:
        """Where the room is inside the art picture: every pixel that is not the stage colour."""
        hour = self.layout.nearest_hour(12)
        image = pygame.image.load(os.path.join(self.art_dir, f"bg-h{hour:02d}.png"))
        if pygame.display.get_surface() is not None:
            image = image.convert()
        stage = pygame.mask.from_threshold(image, self.layout.edge, (3, 3, 3, 255))
        stage.invert()
        rects = stage.get_bounding_rects()
        box = rects[0].unionall(rects[1:]) if len(rects) > 1 else (rects[0] if rects else pygame.Rect(0, 0, *image.get_size()))
        return box, stage

    def _art_mask_on_screen(self) -> pygame.mask.Mask:
        if self.m.k == 1.0:
            return self._room_art_mask
        scaled = self._room_art_mask.scale((self.m.art_w, self.m.art_h))
        self._room_art_mask = scaled  # the art-sized mask is not needed any more
        return scaled

    # ---- loading --------------------------------------------------------------------------
    def _scaled(self, image: pygame.Surface) -> pygame.Surface:
        k = self.m.k
        if k == 1.0:
            return image.convert()
        size = (max(1, round(image.get_width() * k)), max(1, round(image.get_height() * k)))
        return crisp(image.convert(), size)

    def background(self, hour: int) -> pygame.Surface:
        """The room of this hour on a transparent layer (the stage colour around it is cut away)."""
        hour = self.layout.nearest_hour(hour)
        found = self._bg.get(hour)
        if found is None:
            if len(self._bg) >= 2:  # the light slides between two neighbouring hours: keep those
                for old in sorted(self._bg, key=lambda h: abs(h - hour), reverse=True)[:1]:
                    del self._bg[old]
            image = self._scaled(pygame.image.load(os.path.join(self.art_dir, f"bg-h{hour:02d}.png")))
            found = pygame.Surface(image.get_size(), pygame.SRCALPHA)
            self._room_mask_screen.to_surface(found, setsurface=image.convert_alpha(), unsetcolor=(0, 0, 0, 0))
            self._bg[hour] = found
        return found

    MAX_SHEETS = 14  # ten seated people, the tree and two visitors; older sheets are dropped

    def sheet(self, name: str, hour: float) -> Sheet:
        found = self._sheets.pop(name, None)
        if found is None:
            found = Sheet(os.path.join(self.art_dir, name), self.m.k)
            while len(self._sheets) >= self.MAX_SHEETS:
                self._sheets.pop(next(iter(self._sheets)))
        self._sheets[name] = found  # last used: the least recently used is dropped first
        found.tint(0, self.layout.tint_at(hour))
        return found

    def seat_sprite(self, key: str, seat: int, hour: float) -> Optional[Tuple[pygame.Surface, Tuple[int, int]]]:
        person = self.layout.people.get(key) or self.layout.people.get("guest")
        if person is None:
            return None
        found = person["seats"].get(str(seat))
        if found is None:
            return None
        return self.sheet(person["atlas"], hour).frame(found["rect"]), tuple(found["at"])  # type: ignore[return-value]

    def walker_surface(self, key: str, heading: int, pose: str, hour: float) -> Optional[Tuple[pygame.Surface, Tuple[float, float]]]:
        entry = self.layout.walker_frame(key, heading, pose)
        if entry is None and not self.layout.has_walker(key):
            entry = self.layout.walker_frame("guest", heading, pose)
        if entry is None:
            return None
        return self.sheet(entry["atlas"], hour).frame(entry["rect"]), (entry["off"][0], entry["off"][1])

    def tree_patch(self, hour: int) -> Optional[Tuple[pygame.Surface, Tuple[int, int]]]:
        december = self.layout.december
        if not december:
            return None
        rect = december["hours"].get(str(self.layout.nearest_hour(hour)))
        if rect is None:
            return None
        # The patch is cut from the December room at that very hour: no tint.
        sheet = self.sheet(december["atlas"], -1)
        sheet.tint(-1, (1.0, 1.0, 1.0))
        return sheet.frame(rect), tuple(december["at"])  # type: ignore[return-value]

    def occlusion(self) -> pygame.Surface:
        if self._occ is None:
            image = pygame.image.load(os.path.join(self.art_dir, self.layout.occ["file"])).convert()
            if image.get_size() != (self.m.art_w, self.m.art_h):
                image = pygame.transform.scale(image, (self.m.art_w, self.m.art_h))
            self._occ = image
        return self._occ

    # ---- the picture ------------------------------------------------------------------------
    def to_panel(self, art_x: float, art_y: float) -> Tuple[float, float]:
        return self.m.art_x + art_x * self.m.k, self.m.art_y + art_y * self.m.k

    def canvas(self) -> pygame.Surface:
        """The wallpaper and the hard shadow under the room, drawn once as an 8-bit palette surface
        (four colours: wall, wall line and their two shadow shades) so it costs 1.3 MB, not 5."""
        if self._canvas is None:
            w, h = self.size
            shadow_wall = self._multiply(WALL, 120)
            shadow_line = self._multiply(WALL_LINES, 120)
            canvas = pygame.Surface((w, h), depth=8)
            canvas.set_palette([WALL, WALL_LINES, shadow_wall, shadow_line])
            canvas.fill(WALL)
            step = max(8, round(24 * self.m.u))
            line_layer = pygame.Surface((w, h))
            line_layer.fill((0, 0, 0))
            for ix in range(-h // step, w // step + h // step + 2):
                x0 = ix * step
                pygame.draw.line(canvas, WALL_LINES, (x0, 0), (x0 + h, h), 1)
                pygame.draw.line(canvas, WALL_LINES, (x0 + h, 0), (x0, h), 1)
                pygame.draw.line(line_layer, (255, 255, 255), (x0, 0), (x0 + h, h), 1)
                pygame.draw.line(line_layer, (255, 255, 255), (x0 + h, 0), (x0, h), 1)
            # The shadow is the room's mask moved a few pixels; it darkens the wall and the lines alike.
            shifted = pygame.Surface((w, h))
            shifted.fill((0, 0, 0))
            self._room_mask_screen.to_surface(
                shifted, setcolor=(255, 255, 255), unsetcolor=(0, 0, 0),
                dest=(self.m.art_x + round(7 * self.m.u), self.m.art_y + round(9 * self.m.u)),
            )
            shadow = pygame.mask.from_threshold(shifted, (255, 255, 255), (1, 1, 1, 255))
            lines = pygame.mask.from_threshold(line_layer, (255, 255, 255), (1, 1, 1, 255))
            key = (255, 0, 255)
            layer = pygame.Surface((w, h), depth=8)
            for mask, colour in ((shadow, shadow_wall), (shadow.overlap_mask(lines, (0, 0)), shadow_line)):
                layer.set_palette([key, colour])
                layer.fill(key)
                layer.set_colorkey(key)
                mask.to_surface(layer, setcolor=colour, unsetcolor=key)
                canvas.blit(layer, (0, 0))
            self._canvas = canvas
        return self._canvas

    @staticmethod
    def _multiply(colour: Tuple[int, int, int], alpha: int) -> Tuple[int, int, int]:
        """`colour` with black laid over it at this alpha, as SDL blends it (truncating)."""
        keep = 255 - alpha
        return (colour[0] * keep // 255, colour[1] * keep // 255, colour[2] * keep // 255)

    def _blend(self, back: pygame.Surface, low: pygame.Surface, high: Optional[pygame.Surface], mix: float, at: Tuple[int, int]) -> None:
        """Draw `low`, then `high` over it by `mix` (0..1): the light sliding from one hour to the next."""
        back.blit(low, at)
        if high is not None and mix > 0.004:
            high.set_alpha(round(mix * 255))
            back.blit(high, at)
            high.set_alpha(255)

    def _compose_room(self, target: pygame.Surface, rect: pygame.Rect, hour: float, december: bool, dim: Optional[Tuple[int, int, int]]) -> None:
        """The bare room (wallpaper, the two nearest hour pictures mixed once, the tree, a closed screen's dim)
        into `rect` of `target`. The blend happens once a minute when the base is rebuilt, never per frame."""
        rect = rect.clip(target.get_rect())
        if rect.width <= 0 or rect.height <= 0:
            return
        target.set_clip(rect)
        target.blit(self.canvas(), rect.topleft, rect)
        hours = self.layout.hours
        low = max(hours[0], min(hours[-1], int(math.floor(hour))))
        high = low + 1 if low + 1 in hours else None
        mix = min(1.0, max(0.0, hour - low))
        self._blend(target, self.background(low), self.background(high) if high is not None and mix > 0.004 else None, mix, (self.m.art_x, self.m.art_y))
        if december:
            near = self.tree_patch(low)
            if near:
                other = self.tree_patch(high) if high is not None and mix > 0.004 else None
                x, y = self.to_panel(*near[1])
                self._blend(target, near[0], other[0] if other else None, mix, (round(x), round(y)))
        if dim is not None:
            target.fill(dim, rect, special_flags=pygame.BLEND_RGB_MULT)
        target.set_clip(None)

    def build_base(self, view: View) -> None:
        """The whole picture for this view: the bare room at the hour's light, the seated people and their
        name chips, then the two tabs. `base` is the cached blended background for this minute."""
        hour = view.light if view.light else float(view.hour)
        self.hour = hour
        self._december = view.december
        self._dim = view.dim
        base = self.base
        self._compose_room(base, base.get_rect(), hour, view.december, view.dim)
        self._composites.clear()  # the palette tint moved with the hour: rebuild the people from it
        self.placed = []
        self._place(view.present)
        bounds = pygame.Rect(0, 0, *base.get_size())
        for placed in self.placed:
            base.blit(placed.surface, placed.rect.topleft)
        for placed in self.placed:
            if placed.chip is not None and placed.chip_rect is not None:
                base.blit(placed.chip, placed.chip_rect.topleft)
        self.ui.paint(base, view)
        self._tabs = []
        for _, area in self.ui.claims:
            area = area.clip(bounds)
            if area.width > 0 and area.height > 0:
                self._tabs.append((area, base.subsurface(area).copy()))
        self.base_hour = view.hour
        self._last_rects = []
        self.ambient.configure(view.december)

    # ---- the seated people ----------------------------------------------------------------------
    MAX_COMPOSITES = 96  # a seated sprite as it looks in one idle frame; the oldest are dropped

    def _composite(self, placed: Placed) -> pygame.Surface:
        """The person's sprite as it looks with its current idle frames, at screen size."""
        key = (placed.art, placed.seat, placed.body, placed.screen)
        found = self._composites.get(key)
        if found is not None:
            return found
        person = self.layout.people.get(placed.art) or self.layout.people["guest"]
        info = person["seats"][str(placed.seat)]
        sheet = self.sheet(person["atlas"], self.hour)
        x, y, w, h = info["rect"]
        surface = pygame.Surface((w, h), pygame.SRCALPHA)
        surface.blit(sheet.image, (0, 0), (x, y, w, h))
        idle = info.get("idle", {})
        for layer, name in (("body", placed.body), ("screen", str(placed.screen))):
            part = idle.get(layer)
            if not part or name in ("rest", "0"):
                continue
            frame = part["frames"].get(name)
            if frame is None:
                continue
            lx, ly = part["at"][0] - info["at"][0], part["at"][1] - info["at"][1]
            surface.fill((0, 0, 0, 0), (lx, ly, part["size"][0], part["size"][1]))
            surface.blit(sheet.image, (lx, ly), tuple(frame))
        if self.m.k != 1.0:
            surface = crisp(surface, (max(1, round(w * self.m.k)), max(1, round(h * self.m.k))))
        while len(self._composites) >= self.MAX_COMPOSITES:
            self._composites.pop(next(iter(self._composites)))
        self._composites[key] = surface
        return surface

    def _make_placed(self, entry: dict) -> Optional[Placed]:
        art = entry["sprite"] if entry["sprite"] in self.layout.people else "guest"
        person = self.layout.people.get(art)
        if person is None or str(entry["seat"]) not in person["seats"]:
            return None
        info = person["seats"][str(entry["seat"])]
        x, y = self.to_panel(*info["at"])
        w, h = info["rect"][2], info["rect"][3]
        size = (max(1, round(w * self.m.k)), max(1, round(h * self.m.k)))
        placed = Placed(
            entry["seat"], pygame.Rect(round(x), round(y), *size), pygame.Surface((1, 1)), self.layout.seat_depth(entry["seat"]),
            name=entry["name"], art=art, track=anim.track_for(art, entry["seat"]) if self.animated else None,
        )
        placed.surface = self._composite(placed)
        placed.rect.size = placed.surface.get_size()
        return placed

    def _place(self, entries: Sequence[dict]) -> None:
        """Put these people on their seats (no drawing) and lay out their name chips."""
        by_seat = {}
        for entry in entries:
            old = next((p for p in self.placed if p.seat == entry["seat"] and p.name == entry["name"]), None)
            by_seat[entry["seat"]] = old or self._make_placed(entry)
        self.placed = sorted((p for p in by_seat.values() if p is not None), key=lambda p: p.depth)
        taken: List[pygame.Rect] = []
        bounds = pygame.Rect(0, 0, *self.size)
        gap = 2
        for placed in self.placed:
            box = self.chip_surface(placed.name)
            rect = box.get_rect()
            rect.midbottom = (placed.rect.centerx, placed.rect.top + round(6 * self.m.u))
            rect.clamp_ip(bounds)
            rect = self._free_chip_spot(rect, taken, bounds, gap)
            taken.append(rect)
            placed.chip, placed.chip_rect = box, rect

    @staticmethod
    def _free_chip_spot(rect: pygame.Rect, taken: Sequence[pygame.Rect], bounds: pygame.Rect, gap: int) -> pygame.Rect:
        """`rect`, or the nearest spot beside it (above, below, left or right of a chip in the way) where no
        two chips touch: seated names never cover each other."""
        def clashes(r: pygame.Rect) -> bool:
            return any(r.inflate(gap, gap).colliderect(other) for other in taken)

        if not clashes(rect):
            return rect
        for _ in range(4):  # a few rounds, a candidate can land on another chip
            options: List[pygame.Rect] = []
            for other in taken:
                for move in (
                    {"bottom": other.top - gap}, {"top": other.bottom + gap}, {"right": other.left - gap}, {"left": other.right + gap},
                ):
                    candidate = rect.copy()
                    for edge, value in move.items():
                        setattr(candidate, edge, value)
                    candidate.clamp_ip(bounds)
                    if not clashes(candidate):
                        options.append(candidate)
            if options:
                return min(options, key=lambda r: abs(r.centerx - rect.centerx) + 2 * abs(r.centery - rect.centery))
            rect = rect.move(0, -rect.height)  # nothing free around: climb and look again
            rect.clamp_ip(bounds)
        return rect

    def set_people(self, entries: Sequence[dict]) -> List[pygame.Rect]:
        """Change who sits where; returns the screen rectangles that changed (already redrawn in `base`)."""
        before = {p.seat: (p.name, p.rect.copy(), p.chip_rect.copy() if p.chip_rect else None) for p in self.placed}
        self._place(entries)
        after = {p.seat: (p.name, p.rect.copy(), p.chip_rect.copy() if p.chip_rect else None) for p in self.placed}
        dirty: List[pygame.Rect] = []
        for seat in set(before) | set(after):
            if before.get(seat) != after.get(seat):
                for state in (before.get(seat), after.get(seat)):
                    if state:
                        dirty.append(state[1])
                        if state[2]:
                            dirty.append(state[2])
        dirty = _merge(dirty)
        for rect in dirty:
            self.redraw_people(rect)
        return dirty

    def redraw_people(self, rect: pygame.Rect) -> None:
        """Rebuild this rectangle of `base`: the bare room, the people and chips over it, the tabs."""
        rect = rect.clip(self.base.get_rect())
        if rect.width <= 0 or rect.height <= 0:
            return
        base = self.base
        self._compose_room(base, rect, self.hour, self._december, self._dim)
        base.set_clip(rect)
        for placed in self.placed:
            if placed.rect.colliderect(rect):
                base.blit(placed.surface, placed.rect.topleft)
        for placed in self.placed:
            if placed.chip is not None and placed.chip_rect is not None and placed.chip_rect.colliderect(rect):
                base.blit(placed.chip, placed.chip_rect.topleft)
        for area, snapshot in self._tabs:
            if area.colliderect(rect):
                base.blit(snapshot, area.topleft)
        base.set_clip(None)

    def idle_patch_rect(self, placed: Placed, layer: str) -> Optional[pygame.Rect]:
        """The screen rectangle of one idle patch of a seated person (body or monitor), or None."""
        person = self.layout.people.get(placed.art) or self.layout.people.get("guest")
        if person is None:
            return None
        info = person["seats"].get(str(placed.seat))
        if info is None:
            return None
        part = info.get("idle", {}).get(layer)
        if not part:
            return None
        x, y = self.to_panel(part["at"][0], part["at"][1])
        w, h = part["size"]
        return pygame.Rect(round(x), round(y), max(1, round(w * self.m.k)), max(1, round(h * self.m.k))).inflate(2, 2)

    MAX_FRAME_DIFFS = 512

    def _frame_diff(self, atlas: str, first: Sequence[int], second: Sequence[int]) -> Optional[pygame.Rect]:
        """The rectangle where two idle frames really differ, in frame pixels (cached, computed once).

        The patches are the same size; a typing burst or a glance changes a small part of them, so
        redrawing only that part keeps the pixels pushed per frame low."""
        key = (atlas, tuple(first), tuple(second)) if tuple(first) <= tuple(second) else (atlas, tuple(second), tuple(first))
        found = self._frame_diffs.get(key)
        if found is not None or key in self._frame_diffs:
            return found
        sheet = self._sheets.get(atlas)
        if sheet is None:
            return None
        try:
            a = pygame.image.tobytes(sheet.image.subsurface(tuple(first)), "P")
            b = pygame.image.tobytes(sheet.image.subsurface(tuple(second)), "P")
        except (ValueError, pygame.error):
            return None
        width, height = first[2], first[3]
        if len(a) != len(b) or len(a) != width * height:
            return None
        left, top, right, bottom = width, height, -1, -1
        for y in range(height):
            row = y * width
            if a[row:row + width] == b[row:row + width]:
                continue
            top = min(top, y)
            bottom = max(bottom, y)
            for x in range(width):
                if a[row + x] != b[row + x]:
                    left = min(left, x)
                    right = max(right, x)
        if right < 0:
            result = pygame.Rect(0, 0, 0, 0)
        else:
            result = pygame.Rect(left, top, right - left + 1, bottom - top + 1)
        if len(self._frame_diffs) >= self.MAX_FRAME_DIFFS:
            self._frame_diffs.pop(next(iter(self._frame_diffs)))
        self._frame_diffs[key] = result
        return result

    def idle_change_rect(self, placed: Placed, layer: str, before: str, after: str) -> Optional[pygame.Rect]:
        """The area one idle layer change touched: the differing part of its two frames (or of the frame
        and the base sprite it replaces), cached; the whole patch only when that cannot be computed."""
        person = self.layout.people.get(placed.art) or self.layout.people.get("guest")
        if person is None:
            return None
        info = person["seats"].get(str(placed.seat))
        if info is None:
            return None
        part = info.get("idle", {}).get(layer)
        if not part:
            return None
        if before == after:
            return None
        frames = part["frames"]
        width, height = part["size"]
        # The layer is drawn at part["at"] over the base sprite placed at info["at"]; the base pixels it
        # replaces therefore sit at info["rect"] + (part["at"] - info["at"]) in the same sheet.
        left, top = part["at"][0] - info["at"][0], part["at"][1] - info["at"][1]
        base = (info["rect"][0] + left, info["rect"][1] + top, width, height)
        first = base if before in ("rest", "0") else frames.get(before)
        second = base if after in ("rest", "0") else frames.get(after)
        if first is None or second is None:
            return self.idle_patch_rect(placed, layer)
        if first[2] != second[2] or first[3] != second[3]:
            return self.idle_patch_rect(placed, layer)
        diff = self._frame_diff(person["atlas"], first, second)
        if diff is None or diff.width <= 0 or diff.height <= 0:
            return self.idle_patch_rect(placed, layer)
        x, y = self.to_panel(part["at"][0] + diff.x, part["at"][1] + diff.y)
        return pygame.Rect(round(x), round(y), max(1, round(diff.width * self.m.k)), max(1, round(diff.height * self.m.k))).inflate(2, 2)

    def tick_people(self, t: float, screen_frames: int, screen_step: float) -> List[pygame.Rect]:
        """Move everyone to the idle frame of time `t`; returns the small patches that changed (already
        redrawn in `base`)."""
        poses = set(self.layout.idle_poses)
        dirty: List[pygame.Rect] = []
        for placed in self.placed:
            if placed.track is None:
                continue
            body = placed.track.body_at(t)
            if body not in poses:
                body = "rest"
            screen = placed.track.screen_at(t, screen_frames, screen_step) if "screen" in self.layout.idle_layers(placed.art, placed.seat) else 0
            if body != placed.body or screen != placed.screen:
                changed = []
                if body != placed.body:
                    changed.append(("body", placed.body, body))
                if screen != placed.screen:
                    changed.append(("screen", str(placed.screen), str(screen)))
                placed.body, placed.screen = body, screen
                placed.surface = self._composite(placed)
                for layer, old, new in changed:
                    patch = self.idle_change_rect(placed, layer, old, new)
                    if patch is not None:
                        dirty.append(patch)
        for rect in _merge(dirty):
            self.redraw_people(rect)
        return dirty

    def next_idle_due(self, t: float) -> Optional[float]:
        """Seconds until any seated person can change frame."""
        waits = [p.track.next_change(t, self.layout.screen_step) for p in self.placed if p.track is not None and self.layout.idle_poses]
        return min(waits) if waits else None

    def chip_surface(self, name: str) -> pygame.Surface:
        """A name chip: dark label, thin cream outline, the name in white (built once, kept)."""
        found = self._chips.get(name)
        if found is not None:
            return found
        u = self.m.u
        label = self.text.get(self.fonts.get(20), name, ON_ACCENT)
        pad_x, pad_y = round(10 * u), round(3 * u)
        box = pygame.Surface((label.get_width() + 2 * pad_x, label.get_height() + 2 * pad_y), pygame.SRCALPHA)
        radius = round(4 * u)
        pygame.draw.rect(box, CHIP, box.get_rect(), border_radius=radius)
        pygame.draw.rect(box, SURFACE, box.get_rect(), width=max(1, round(1.5 * u)), border_radius=radius)
        box.blit(label, (pad_x, pad_y))
        self._chips[name] = box
        return box

    def chip_rect(self, name: str, cx: int, bottom: int, bounds: Optional[pygame.Rect] = None) -> pygame.Rect:
        """Where a chip goes: centred on `cx`, lower edge at `bottom`, kept inside `bounds`."""
        rect = self.chip_surface(name).get_rect()
        rect.midbottom = (cx, bottom)
        rect.clamp_ip(bounds if bounds is not None else pygame.Rect(0, 0, *self.size))
        return rect

    def chip(
        self,
        target: pygame.Surface,
        name: str,
        cx: int,
        bottom: int,
        bounds: Optional[pygame.Rect] = None,
    ) -> pygame.Rect:
        """Draw a chip centred on `cx` with its lower edge at `bottom`, kept inside `bounds`."""
        box = self.chip_surface(name)
        rect = self.chip_rect(name, cx, bottom, bounds)
        target.blit(box, rect.topleft)
        return rect

    # ---- painting on the display ------------------------------------------------------------------
    def _restore_overlays(self, screen: pygame.Surface, regions: Sequence[pygame.Rect]) -> None:
        """Put the name chips of the seated people and the two tabs back over `regions` (panel coordinates):
        they are the top layer, above monitors, snow, tree lights and the walkers."""
        panel = self.m.panel
        overlays = [p.chip_rect for p in self.placed if p.chip_rect is not None] + [area for area, _ in self._tabs]
        for overlay in overlays:
            for region in regions:
                part = overlay.clip(region)
                if part.width > 0 and part.height > 0:
                    screen.blit(self.base, (panel.x + part.x, panel.y + part.y), part)

    def paint_full(self, screen: pygame.Surface, walkers: Sequence[Tuple[str, str, Pose]] = ()) -> None:
        """The whole screen: `base`, the snow and tree lights, the walkers."""
        screen.blit(self.base, (0, 0))
        self.ambient.draw(screen, self.hour)
        self._restore_overlays(screen, [pygame.Rect(0, 0, *self.m.panel.size)])
        self._last_rects = []
        self.paint(screen, [], walkers)

    def paint(self, screen: pygame.Surface, dirty: Sequence[pygame.Rect], walkers: Sequence[Tuple[str, str, Pose]], walkers_moved: bool = True) -> List[pygame.Rect]:
        """Redraw the `dirty` rectangles (and the places the visitors were and are) from `base`, put the
        snow, the tree lights and the visitors over them. Returns the rectangles to flip. `walkers_moved`
        false means the visitors stand still: only `dirty` is pushed, not their unchanged rectangles."""
        panel = self.m.panel
        area = pygame.Rect(0, 0, *panel.size)
        drawn: List[Tuple[pygame.Rect, pygame.Surface, Pose, str]] = []
        all_rects: List[pygame.Rect] = []
        drawn_regions: List[pygame.Rect] = []
        regions = list(dirty) + (list(self._last_rects) if walkers_moved else [])
        for key, name, pose in walkers:
            if pose.state == "gone" or pose.scale <= 0.02:
                continue
            found = self.walker_surface(key, pose.heading, pose.frame, self.hour)
            if found is None:
                continue
            surface, off = found
            foot = self.layout.project(pose.x, 0, pose.z)
            fx = round(foot[0] / 2) * 2  # the art is drawn on a 2 art-px grid
            fy = round(foot[1] / 2) * 2
            if pose.scale < 0.999:
                size = (max(1, round(surface.get_width() * pose.scale)), max(1, round(surface.get_height() * pose.scale)))
                full = pygame.Surface(surface.get_size(), pygame.SRCALPHA)
                full.blit(surface, (0, 0))
                surface = pygame.transform.smoothscale(full, size)
                off = (off[0] * pose.scale, off[1] * pose.scale)
            px, py = self.to_panel(fx + off[0], fy + off[1])
            rect = pygame.Rect(round(px), round(py), *surface.get_size())
            padded = rect.inflate(round(8 * self.m.u), round(6 * self.m.u))
            all_rects.append(padded)
            if pose.scale >= 0.9 and pose.state != "gone":
                chip_rect = self.chip_rect(name, panel.x + rect.centerx, panel.y + rect.top + round(4 * self.m.u), bounds=panel)
                all_rects.append(chip_rect.move(-panel.x, -panel.y))
            if not walkers_moved and not any(padded.colliderect(region) for region in dirty):
                continue  # already on screen, and no dirty rectangle touches it: do not touch the pixels
            drawn.append((rect, surface, pose, name))
            drawn_regions.append(padded)
            regions.append(padded)

        clipped = _merge([r.clip(area) for r in regions if r.clip(area).width > 0])
        for rect in clipped:
            screen.set_clip(rect.move(panel.topleft))
            screen.blit(self.base, (panel.x + rect.x, panel.y + rect.y), rect)
            self.ambient.draw(screen, self.hour)
        screen.set_clip(None)

        for rect, surface, pose, name in drawn:
            screen.blit(surface, (panel.x + rect.x, panel.y + rect.y))
            self._occlude(screen, rect, pose)
        drawn_chips: List[pygame.Rect] = []
        for rect, surface, pose, name in drawn:
            if pose.scale >= 0.9 and pose.state != "gone":
                chip_rect = self.chip(screen, name, panel.x + rect.centerx, panel.y + rect.top + round(4 * self.m.u), bounds=panel)
                drawn_chips.append(chip_rect.move(-panel.x, -panel.y))

        self._last_rects = _merge([r for r in all_rects if r.width > 0])
        pushed = clipped + (self._last_rects if walkers_moved else [])
        self._restore_overlays(screen, pushed + drawn_regions + drawn_chips)
        return [r.move(panel.x, panel.y).clip(screen.get_rect()) for r in _merge(pushed)]

    def _occlude(self, screen: pygame.Surface, rect: pygame.Rect, pose: Pose) -> None:
        """Put back what stands nearer the camera than the visitor: desks, monitors, seated people."""
        panel = self.m.panel
        depth = (pose.x + pose.z) / math.sqrt(2)
        threshold = int((depth + OCCLUDE_MARGIN) * self.layout.occ["scale"])
        area = pygame.Rect(0, 0, *panel.size)
        visible = rect.clip(area)
        if visible.width <= 0 or visible.height <= 0:
            return
        if threshold < 255:
            occ_area = pygame.Rect(visible.x - self.m.art_x, visible.y - self.m.art_y, visible.w, visible.h)
            occ_area = occ_area.clip(pygame.Rect(0, 0, self.m.art_w, self.m.art_h))
            if occ_area.width > 0 and occ_area.height > 0:
                # Pixels whose value is above the threshold: |v - 255| < 255 - threshold.
                limit = 255 - threshold
                mask = pygame.mask.from_threshold(
                    self.occlusion().subsurface(occ_area), (255, 255, 255, 255), (limit, limit, limit, 255)
                )
                target = pygame.Rect(panel.x + occ_area.x + self.m.art_x, panel.y + occ_area.y + self.m.art_y, *occ_area.size)
                base_part = self.base.subsurface(pygame.Rect(occ_area.x + self.m.art_x, occ_area.y + self.m.art_y, *occ_area.size))
                mask.to_surface(screen.subsurface(target), setsurface=base_part, unsetcolor=None, setcolor=None)
        for placed in self.placed:
            if placed.depth > depth + 0.2 and placed.rect.colliderect(visible):
                # Only the part inside the visitor's own area: anything outside it is not repainted afterwards.
                part = placed.rect.clip(visible)
                screen.blit(placed.surface, (panel.x + part.x, panel.y + part.y), part.move(-placed.rect.x, -placed.rect.y))

    def forget_walkers(self) -> None:
        self._last_rects = []


# ---- the two tabs --------------------------------------------------------------------------------
def _corner_rects(rect: pygame.Rect, cut: Tuple[int, ...] = (2, 1)) -> List[pygame.Rect]:
    """A rectangle with pixel-stepped corners as a list of rectangles (no anti-aliasing anywhere)."""
    x, y, w, h = rect
    rows = [pygame.Rect(x + inset, y + i, w - 2 * inset, 1) for i, inset in enumerate(cut)]
    rows += [pygame.Rect(x + inset, y + h - 1 - i, w - 2 * inset, 1) for i, inset in enumerate(cut)]
    rows.append(pygame.Rect(x, y + len(cut), w, h - 2 * len(cut)))
    return rows


def _fill_notched(surf: pygame.Surface, rect: pygame.Rect, color, cut: Tuple[int, ...] = (2, 1)) -> None:
    if len(color) == 4:
        layer = pygame.Surface(rect.size, pygame.SRCALPHA)
        for r in _corner_rects(pygame.Rect(0, 0, *rect.size), cut):
            layer.fill(color, r)
        surf.blit(layer, rect.topleft)
        return
    for r in _corner_rects(rect, cut):
        surf.fill(color, r)


def _shade(color: Tuple[int, ...], f: float) -> Tuple[int, int, int]:
    return tuple(max(0, min(255, round(c * f))) for c in color[:3])  # type: ignore[return-value]


def _alpha_rect(surf: pygame.Surface, rect: pygame.Rect, color) -> None:
    layer = pygame.Surface(rect.size, pygame.SRCALPHA)
    layer.fill(color)
    surf.blit(layer, rect.topleft)


class Ui:
    """The clock tab, the day table tab and the plain screens."""

    def __init__(self, scene: Scene):
        self.scene = scene
        self.m = scene.m
        self.fonts = scene.fonts
        self.text = scene.text
        self.claims: List[Tuple[str, pygame.Rect]] = []  # what the tabs covered at the last paint (tests, previews)

    def _u(self, value: float) -> int:
        return round(value * self.m.u)

    def blit_text(self, screen: pygame.Surface, font: pygame.font.Font, text: str, color: Tuple[int, ...], pos: Tuple[int, int], anchor: str = "topleft", shadow=None) -> pygame.Rect:
        if shadow is not None:
            off = max(1, self._u(2))
            s = self.text.get(font, text, shadow)
            screen.blit(s, s.get_rect(**{anchor: (pos[0] + off, pos[1] + off)}))
        surface = self.text.get(font, text, color)
        rect = surface.get_rect(**{anchor: pos})
        screen.blit(surface, rect)
        return rect

    def spaced(self, surf, text: str, size: float, color, pos: Tuple[int, int], anchor: str = "midleft", gap: float = 1.5, shadow=None, max_width: Optional[int] = None) -> pygame.Rect:
        """Letter-spaced caps for title bars and ribbons."""
        font = self.fonts.get(size)
        gap_px = self._u(gap)
        while max_width is not None and size > 10:
            width = sum(font.size(ch)[0] for ch in text) + gap_px * (len(text) - 1)
            if width <= max_width:
                break
            size -= 1
            font = self.fonts.get(size)
        glyphs = [self.text.get(font, ch, tuple(color[:3])) for ch in text]
        width = sum(g.get_width() for g in glyphs) + gap_px * (len(glyphs) - 1)
        rect = pygame.Rect(0, 0, width, glyphs[0].get_height())
        setattr(rect, anchor, pos)
        x = rect.x
        for index, img in enumerate(glyphs):
            if shadow is not None:
                surf.blit(self.text.get(font, text[index], tuple(shadow[:3])), (x, rect.y + max(1, self._u(1.5))))
            surf.blit(img, (x, rect.y))
            x += img.get_width() + gap_px
        return rect

    def tab(self, surf: pygame.Surface, rect: pygame.Rect, title: str, name: str, right: Optional[str] = None) -> pygame.Rect:
        """A tab: hard shadow, 2 px dark outline, red title bar with a lit top edge, cream body with a
        thin inner frame. Returns the body rectangle (below the title bar, inside the frame)."""
        b = max(2, self._u(2))
        off = self._u(5)
        _fill_notched(surf, rect.move(off, off), (0, 0, 0, 120))
        _fill_notched(surf, rect, OUT)
        inner = rect.inflate(-2 * b, -2 * b)
        bar = pygame.Rect(inner.x, inner.y, inner.w, self._u(32))
        _fill_notched(surf, bar, TITLE, (1,))
        surf.fill(TITLE_HI, pygame.Rect(bar.x + 1, bar.y + 1, bar.w - 2, max(1, self._u(2))))
        surf.fill(TITLE_LO, pygame.Rect(bar.x, bar.bottom - max(2, self._u(3)), bar.w, max(2, self._u(3))))
        surf.fill(OUT, pygame.Rect(bar.x, bar.bottom, bar.w, max(1, self._u(2))))
        body = pygame.Rect(inner.x, bar.bottom + max(1, self._u(2)), inner.w, inner.bottom - bar.bottom - max(1, self._u(2)))
        surf.fill(BODY, body)
        surf.fill(BODY_SHADE, pygame.Rect(body.x, body.bottom - self._u(4), body.w, self._u(4)))
        frame = body.inflate(-self._u(8), -self._u(8))
        frame.h -= self._u(2)
        pygame.draw.rect(surf, BODY_LINE, frame, width=1)
        right_w = 0
        if right:
            right_rect = self.blit_text(surf, self.fonts.get(17), right, (255, 226, 190), (bar.right - self._u(12), bar.centery - self._u(1)), "midright")
            right_w = right_rect.w + self._u(12)
        self.spaced(surf, title, 17, (255, 246, 232), (bar.x + self._u(12), bar.centery - self._u(1)), "midleft", shadow=TITLE_LO,
                    max_width=bar.w - self._u(24) - right_w)
        self.claims.append((name, rect.inflate(self._u(10), self._u(10))))
        return body

    # -- the table -----------------------------------------------------------------------------------
    def heat_size(self, columns: int, rows: int) -> Tuple[int, int]:
        st = HEAT
        width = self._u(st["name_w"]) + columns * self._u(st["cell_w"] + st["gx"]) - self._u(st["gx"])
        height = rows * self._u(st["cell_h"] + st["gy"]) - self._u(st["gy"]) + self._u(st["axis"])
        return width, height

    def cell(self, surf: pygame.Surface, rect: pygame.Rect, booked: bool, now: bool) -> None:
        if booked:
            color = NOW_FILL if now else TITLE
            surf.fill(_shade(color, 0.5), rect)
            surf.fill(color, rect.inflate(-2, -2))
            surf.fill(_shade(color, 1.4), pygame.Rect(rect.x + 1, rect.y + 1, rect.w - 2, 1))
        else:
            surf.fill(CELL_OFF, rect)
            surf.fill(_shade(CELL_OFF, 0.9), pygame.Rect(rect.x, rect.bottom - 1, rect.w, 1))

    def heat(self, surf: pygame.Surface, view: View, rows: Sequence[dict], x: int, y: int) -> pygame.Rect:
        """People down, hours across. The column of the current hour is marked on a day screen."""
        st = HEAT
        first, end = view.first_hour, view.end_hour
        cols = end - first
        cw, ch, gx, gy = self._u(st["cell_w"]), self._u(st["cell_h"]), self._u(st["gx"]), self._u(st["gy"])
        name_w = self._u(st["name_w"])
        grid_x = x + name_w
        grid_h = len(rows) * (ch + gy) - gy
        now_col = view.hour - first if view.show_now else -1
        minutes = int(view.clock.split(":")[1])
        if 0 <= now_col < cols:
            pad = self._u(3)
            band = pygame.Rect(grid_x + now_col * (cw + gx) - gx // 2 - pad, y - self._u(5), cw + 2 * pad, grid_h + self._u(5) + self._u(5))
            _alpha_rect(surf, band, BAND)
        for r, entry in enumerate(rows):
            ry = y + r * (ch + gy)
            inside = view.show_now and entry["from"] <= view.hour < entry["to"]
            color = TAB_INK if (inside or not view.show_now) else (130, 108, 104)
            font = self.fonts.fit(entry["name"], st["name_size"], name_w - self._u(6))
            self.blit_text(surf, font, entry["name"], color, (x, ry + ch // 2), "midleft")
            for c in range(cols):
                hour = first + c
                cell = pygame.Rect(grid_x + c * (cw + gx), ry, cw, ch)
                self.cell(surf, cell, entry["from"] <= hour < entry["to"], hour == view.hour and view.show_now)
        ay = y + grid_h + self._u(5)
        for c in range(cols):
            hour = first + c
            if hour % 2 == 0:
                self.blit_text(surf, self.fonts.get(st["axis_size"]), f"{hour:02d}", TAB_MUTED, (grid_x + c * (cw + gx) + cw // 2, ay), "midtop")
        if 0 <= now_col < cols:
            self.blit_text(surf, self.fonts.get(st["axis_size"] + 1), "now", TITLE, (grid_x + now_col * (cw + gx) + cw // 2, y - self._u(9)), "midbottom")
            fx = grid_x + now_col * (cw + gx) + round(cw * minutes / 60)
            pygame.draw.line(surf, OUT, (fx, y - self._u(5)), (fx, y + grid_h + self._u(3)), max(2, self._u(2)))
        return pygame.Rect(x, y, *self.heat_size(cols, len(rows)))

    # -- painting ---------------------------------------------------------------------------------
    def paint(self, base: pygame.Surface, view: View) -> None:
        self.claims = []
        self.clock_tab(base, view)
        self.day_tab(base, view)
        if view.offline:
            self.blit_text(base, self.fonts.get(16), "offline", (255, 226, 190), (self.m.width - self._u(14), self.m.height - self._u(8)), "bottomright")

    def clock_tab(self, surf: pygame.Surface, view: View) -> None:
        m = self._u(14)
        tw = self.fonts.get(92).size(view.clock)[0]
        pad = self._u(24)
        ribbon = self._u(34) if view.ribbon else 0
        win = pygame.Rect(0, 0, tw + 2 * pad, self._u(172) + ribbon)
        win.topright = (self.m.width - m, m)
        body = self.tab(surf, win, "ROOM 310 CLOCK", "clock")
        self.blit_text(surf, self.fonts.get(92), view.clock, TITLE, (body.centerx, body.y - self._u(5)), "midtop", shadow=(236, 214, 196))
        date_font = self.fonts.fit(view.long_date, 24, body.w - self._u(16))
        self.blit_text(surf, date_font, view.long_date, TAB_INK, (body.centerx, body.bottom - self._u(13) - ribbon), "midbottom")
        if view.ribbon:
            strip = pygame.Rect(body.x + self._u(8), body.bottom - self._u(36), body.w - self._u(16), self._u(24))
            surf.fill(OUT, strip)
            surf.fill(TITLE, strip.inflate(-2, -2))
            self.spaced(surf, view.ribbon, 15, (255, 246, 232), strip.center, "center", gap=1.2, max_width=strip.w - self._u(12))

    def day_tab(self, surf: pygame.Surface, view: View) -> None:
        m = self._u(14)
        rows = list(view.roster)
        more = max(0, len(rows) - MAX_ROWS)
        rows = rows[:MAX_ROWS]
        columns = view.end_hour - view.first_hour
        if rows:
            w, h = self.heat_size(columns, len(rows))
            content = h + self._u(26) + (self._u(22) if more else 0)
        else:
            w, h = self.heat_size(columns, 3)
            content = self._u(58)
        win = pygame.Rect(0, 0, w + self._u(40), self._u(32) + self._u(2) + self._u(8) + content + self._u(10) + self._u(4))
        win.bottomleft = (m, self.m.height - m)
        pill = view.pill or f"{view.free} free seat{'' if view.free == 1 else 's'}"
        body = self.tab(surf, win, view.title, "today", right=pill)
        if not rows:
            self.blit_text(surf, self.fonts.get(22), "Nobody booked.", TAB_MUTED, (body.centerx, body.centery - self._u(2)), "center")
            return
        self.heat(surf, view, rows, body.x + self._u(18), body.y + self._u(26))
        if more:
            self.blit_text(surf, self.fonts.get(17), f"+ {more} more", TAB_MUTED, (body.right - self._u(16), body.bottom - self._u(14)), "bottomright")

    def draw_day(self, screen: pygame.Surface, view: View) -> None:
        """Rebuild the picture for this view and put it on the screen."""
        self.scene.build_base(view)
        self.scene.paint_full(screen)

    # ---- plain screens -------------------------------------------------------------------------
    def message(self, screen: pygame.Surface, title: str, lines: Sequence[str] = ()) -> None:
        screen.fill(PAGE)
        m = self.m
        self.blit_text(screen, self.fonts.get(56), title, ACCENT, (m.width // 2, m.height // 2 - self._u(60 + 22 * len(lines))), "center")
        y = m.height // 2 - self._u(20)
        for line in lines:
            self.blit_text(screen, self.fonts.get(28), line, INK, (m.width // 2, y), "center")
            y += self._u(44)

    def black(self, screen: pygame.Surface) -> None:
        screen.fill((0, 0, 0))
