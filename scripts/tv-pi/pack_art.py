"""Cuts the raw frames of build-art.mjs into the small files the Pi downloads.

usage: python3 -I scripts/tv-pi/pack_art.py <raw dir> <out dir>

Everything is a palette PNG (flat pixel-art colours, so nothing visible changes):
  bg-hNN.png           the empty room at hour NN (opaque)
  seat-<key>.png       atlas: one person seated on each of the 10 seats (transparent)
  walk-<key>.png       atlas: a visitor in 8 headings x (stand, talk, three walk poses)
  tree.png             atlas: the December tree as a patch per hour
  occ.png              8-bit map: how far toward the camera the surface at each pixel stands
  layout.json          camera, seat and sprite positions, paths, light tints
  manifest.json        versioned file list with sha256 (the Pi downloads only what changed)

A sprite is the difference between a frame and the empty room it was drawn in, so it keeps
exactly what the 3D scene showed: the person, their desk things, and the furniture edges
that hide them. Holes inside a sprite (a pixel of the person equal to the room behind it)
are filled.
"""
import base64
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

SCHEMA = 1
ATLAS_WIDTH = 640  # per unit of render scale (a scale 2 build packs into 1280)
PEOPLE_COLOURS = 127  # plus one transparent entry (a PNG palette holds 256)
BG_COLOURS = 256
FLOOR_HEIGHT_CM = 7  # surfaces lower than this never hide a walker (the floor, rugs)


def load(path: Path) -> np.ndarray:
    return np.array(Image.open(path).convert("RGB"), dtype=np.int16)


def fill_holes(mask: np.ndarray) -> np.ndarray:
    """Pixels of the mask's background that no path reaches from the border become part of it."""
    if not mask.any():
        return mask
    ys, xs = np.where(mask)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    box = np.pad(mask[y0:y1, x0:x1], 1)
    rows, cols = box.shape
    outside = np.zeros_like(box, dtype=bool)
    stack = [(0, 0)]
    outside[0, 0] = True
    while stack:
        r, c = stack.pop()
        for nr, nc in ((r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)):
            if 0 <= nr < rows and 0 <= nc < cols and not box[nr, nc] and not outside[nr, nc]:
                outside[nr, nc] = True
                stack.append((nr, nc))
    filled = mask.copy()
    filled[y0:y1, x0:x1] = ~outside[1:-1, 1:-1]
    return filled


def cut(frame: np.ndarray, reference: np.ndarray, extra=()):
    """(rgba array, x, y) of what differs between frame and reference, or None when nothing does.

    `extra` are more boxes (x0, y0, x1, y1) the picture must cover (transparent where nothing differs)."""
    mask = (np.abs(frame - reference).max(axis=2) > 0)
    if not mask.any():
        return None
    mask = fill_holes(mask)
    ys, xs = np.where(mask)
    x0, x1, y0, y1 = int(xs.min()), int(xs.max()) + 1, int(ys.min()), int(ys.max()) + 1
    for ex0, ey0, ex1, ey1 in extra:
        x0, y0, x1, y1 = min(x0, ex0), min(y0, ey0), max(x1, ex1), max(y1, ey1)
    rgba = np.zeros((y1 - y0, x1 - x0, 4), dtype=np.uint8)
    rgba[..., :3] = frame[y0:y1, x0:x1].astype(np.uint8)
    rgba[..., 3] = mask[y0:y1, x0:x1] * 255
    return rgba, x0, y0


def quantise_rgba(rgba: np.ndarray, colours: int) -> Image.Image:
    """Palette image whose entry 0 is transparent and the others the quantised opaque colours."""
    alpha = rgba[..., 3] > 0
    rgb = rgba[..., :3].copy()
    if alpha.any():
        rgb[~alpha] = rgb[alpha][0]
    quantised = Image.fromarray(rgb).quantize(
        colors=colours, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE
    )
    palette = quantised.getpalette()[: colours * 3]
    data = np.array(quantised, dtype=np.uint8) + 1
    data[~alpha] = 0
    out = Image.frombytes("P", (data.shape[1], data.shape[0]), data.tobytes())
    out.putpalette([0, 0, 0] + palette)
    out.info["transparency"] = 0
    return out


def pack(sprites: dict):
    """Shelf-pack {name: rgba}; returns (atlas rgba, {name: [x, y, w, h]})."""
    order = sorted(sprites, key=lambda name: -sprites[name].shape[0])
    x = y = shelf = 0
    rects = {}
    for name in order:
        h, w = sprites[name].shape[:2]
        if x + w > ATLAS_WIDTH:
            x, y, shelf = 0, y + shelf + 1, 0
        rects[name] = [x, y, w, h]
        x += w + 1
        shelf = max(shelf, h)
    height = y + shelf
    atlas = np.zeros((max(1, height), ATLAS_WIDTH, 4), dtype=np.uint8)
    for name, (rx, ry, rw, rh) in rects.items():
        atlas[ry : ry + rh, rx : rx + rw] = sprites[name]
    # Trim the unused right edge.
    used = max((r[0] + r[2] for r in rects.values()), default=1)
    return atlas[:, :used], rects


def save_png(image: Image.Image, path: Path) -> None:
    image.save(path, optimize=True)


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> int:
    raw, out = Path(sys.argv[1]), Path(sys.argv[2])
    meta = json.loads((raw / "meta.json").read_text())
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*"):
        if old.is_file():
            old.unlink()

    # The page is size CSS px; a render at device pixel ratio `scale` makes every picture size * scale and the
    # camera map (in CSS px) must be scaled the same. The depth map is read at CSS size (it is only an occlusion test).
    scale = int(meta.get("scale", 1))
    global ATLAS_WIDTH
    ATLAS_WIDTH = 640 * scale
    depth_w, depth_h = meta["size"]["width"], meta["size"]["height"]
    width, height = depth_w * scale, depth_h * scale
    hours = meta["hours"]
    ref_hour = meta["refHour"]
    ox, oy = (v * scale for v in meta["origin"])
    ex = [(meta["ex"][0] - meta["origin"][0]) * scale, (meta["ex"][1] - meta["origin"][1]) * scale]
    ey = [(meta["ey"][0] - meta["origin"][0]) * scale, (meta["ey"][1] - meta["origin"][1]) * scale]
    ez = [(meta["ez"][0] - meta["origin"][0]) * scale, (meta["ez"][1] - meta["origin"][1]) * scale]

    def project(x: float, y: float, z: float):
        return [ox + x * ex[0] + y * ey[0] + z * ez[0], oy + x * ex[1] + y * ey[1] + z * ez[1]]

    # The measured positions must agree with the affine camera map (the pass snaps to a 2 px grid).
    for key in ("check0", "check1"):
        if key in meta:
            c = meta[key]
            predicted = project(c["x"], 0, c["z"])
            if abs(predicted[0] - c["project"][0] * scale) > scale or abs(predicted[1] - c["project"][1] * scale) > scale:
                print(f"camera map off at {key}: {predicted} vs {c['project']}", file=sys.stderr)
                return 1

    layout: dict = {
        "schema": SCHEMA,
        "canvas": [width, height],
        "scale": scale,
        "project": {"origin": [ox, oy], "ex": ex, "ey": ey, "ez": ez},
        "hours": hours,
        "ref_hour": ref_hour,
    }

    # ---- backgrounds and light tints -----------------------------------------------------
    reference = load(raw / f"bg-h{ref_hour:02d}.png")
    layout["edge"] = [int(v) for v in reference[0, 0]]
    room_rows = slice(height // 2, height)  # desks and floor: no window, no wall gradient
    base_mean = reference[room_rows].reshape(-1, 3).mean(axis=0)
    tints = {}
    for hour in hours:
        frame = load(raw / f"bg-h{hour:02d}.png")
        unique = len(np.unique(frame.reshape(-1, 3), axis=0))
        image = Image.fromarray(frame.astype(np.uint8))
        colours = min(BG_COLOURS, unique)
        image = image.quantize(colors=colours, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
        save_png(image, out / f"bg-h{hour:02d}.png")
        ratio = frame[room_rows].reshape(-1, 3).mean(axis=0) / base_mean
        tints[str(hour)] = [round(float(v), 3) for v in ratio]
        print(f"bg-h{hour:02d}: {unique} colours, {(out / f'bg-h{hour:02d}.png').stat().st_size} bytes")
    layout["tints"] = tints

    # ---- December tree: a patch per hour -------------------------------------------------
    patches = {}
    union = None
    for hour in hours:
        plain = load(raw / f"bg-h{hour:02d}.png")
        dec = load(raw / f"bgdec-h{hour:02d}.png")
        mask = np.abs(plain - dec).max(axis=2) > 0
        if mask.any():
            ys, xs = np.where(mask)
            box = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
            union = box if union is None else (
                min(union[0], box[0]), min(union[1], box[1]), max(union[2], box[2]), max(union[3], box[3])
            )
    if union is not None:
        x0, y0, x1, y1 = union
        for hour in hours:
            plain = load(raw / f"bg-h{hour:02d}.png")
            dec = load(raw / f"bgdec-h{hour:02d}.png")
            mask = fill_holes(np.abs(plain - dec).max(axis=2) > 0)[y0:y1, x0:x1]
            rgba = np.zeros((y1 - y0, x1 - x0, 4), dtype=np.uint8)
            rgba[..., :3] = dec[y0:y1, x0:x1].astype(np.uint8)
            rgba[..., 3] = mask * 255
            patches[str(hour)] = rgba
        atlas, rects = pack(patches)
        save_png(quantise_rgba(atlas, PEOPLE_COLOURS), out / "tree.png")
        layout["december"] = {
            "atlas": "tree.png",
            "at": [x0, y0],
            "hours": {hour: rect for hour, rect in rects.items()},
        }
        print(f"tree: patch {x1 - x0}x{y1 - y0}, {(out / 'tree.png').stat().st_size} bytes")

    # ---- seated people -------------------------------------------------------------------
    idle_poses = meta.get("idlePoses", [])
    screen_frames = int(meta.get("screenFrames", 1))
    people_layout = {}
    for key in meta["people"]:
        sprites, places, idle = {}, {}, {}
        for seat in meta["seatNumbers"]:
            rest = load(raw / f"seat-{key}-{seat}.png")
            # What the idle frames change: the union of their differences from the rest frame, per layer.
            layers = {}
            for layer, names in (("body", idle_poses), ("screen", [f"s{j}" for j in range(1, screen_frames)])):
                frames = {}
                box = None
                for name in names:
                    path = raw / f"idle-{key}-{seat}-{name}.png"
                    if not path.exists():
                        continue
                    frame = load(path)
                    mask = np.abs(frame - rest).max(axis=2) > 0
                    frames[name] = frame
                    if mask.any():
                        ys, xs = np.where(mask)
                        b = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
                        box = b if box is None else (min(box[0], b[0]), min(box[1], b[1]), max(box[2], b[2]), max(box[3], b[3]))
                if frames and box is not None:
                    layers[layer] = (box, frames)
            extra = [box for box, _ in layers.values()]
            found = cut(rest, reference, extra)
            if found is None:
                print(f"{key} seat {seat}: nothing differs from the empty room", file=sys.stderr)
                return 1
            rgba, x, y = found
            sprites[str(seat)] = rgba
            places[str(seat)] = [x, y]
            # Each idle frame is a transparent-where-the-room-shows crop of its layer's box.
            for layer, (box, frames) in layers.items():
                x0, y0, x1, y1 = box
                for name, frame in frames.items():
                    mask = fill_holes(np.abs(frame - reference).max(axis=2) > 0)[y0:y1, x0:x1]
                    patch = np.zeros((y1 - y0, x1 - x0, 4), dtype=np.uint8)
                    patch[..., :3] = frame[y0:y1, x0:x1].astype(np.uint8)
                    patch[..., 3] = mask * 255
                    sprites[f"{seat}-{layer}-{name}"] = patch
                idle.setdefault(str(seat), {})[layer] = {"at": [x0, y0], "size": [x1 - x0, y1 - y0], "frames": {}}
        atlas, rects = pack(sprites)
        name = f"seat-{key}.png"
        save_png(quantise_rgba(atlas, PEOPLE_COLOURS), out / name)
        seats_layout = {}
        for seat in places:
            seats_layout[seat] = {"rect": rects[seat], "at": places[seat]}
        for seat, layers in idle.items():
            for layer, info in layers.items():
                prefix = f"{seat}-{layer}-"
                info["frames"] = {n[len(prefix):]: rect for n, rect in rects.items() if n.startswith(prefix)}
            seats_layout[seat]["idle"] = layers
        people_layout[key] = {"atlas": name, "seats": seats_layout}
        print(f"{name}: {(out / name).stat().st_size} bytes")
    layout["people"] = people_layout
    layout["idle"] = {
        "poses": idle_poses,
        "screen_frames": screen_frames,
        "screen_step": meta.get("screenStep", 0.5),
    }
    if meta.get("tree"):
        tree = meta["tree"]
        layout["tree"] = {
            "cx": tree["cx"], "base": tree["base"], "cz": tree["cz"],
            "lights": [[round(x * scale, 1), round(y * scale, 1)] for x, y in tree["lights"]],
        }

    # ---- visitors ------------------------------------------------------------------------
    walk_ref = meta["walkRef"]
    foot = project(walk_ref["x"], 0, walk_ref["z"])
    walk_reference = load(raw / "bg-walk-ref.png")
    walkers = {}
    for key in meta["visitors"]:
        sprites, offsets = {}, {}
        for heading in range(meta["headings"]):
            for pose in meta["walkPoses"]:
                path = raw / f"walk-{key}-{heading}-{pose}.png"
                if not path.exists():
                    continue
                found = cut(load(path), walk_reference)
                if found is None:
                    print(f"{key} heading {heading} {pose}: nothing differs", file=sys.stderr)
                    return 1
                rgba, x, y = found
                name = f"{heading}-{pose}"
                sprites[name] = rgba
                offsets[name] = [x - foot[0], y - foot[1]]
        atlas, rects = pack(sprites)
        name = f"walk-{key}.png"
        save_png(quantise_rgba(atlas, PEOPLE_COLOURS), out / name)
        frames = {}
        for frame, rect in rects.items():
            heading, pose = frame.split("-", 1)
            frames.setdefault(heading, {})[pose] = {"rect": rect, "off": offsets[frame]}
        walkers[key] = {"atlas": name, "frames": frames}
        print(f"{name}: {(out / name).stat().st_size} bytes")
    layout["walkers"] = walkers
    layout["walk_stride"] = meta["stride"]
    layout["paths"] = meta["plans"]
    layout["seats"] = {
        str(seat["number"]): {"world": [seat["x"], seat["z"]], "foot": project(seat["x"], 0, seat["z"])}
        for seat in meta["seats"]
    }

    # ---- what hides what -------------------------------------------------------------------
    g = np.frombuffer(base64.b64decode((raw / "depth-g.b64").read_text()), dtype=np.uint8).reshape(depth_h, depth_w)
    h = np.frombuffer(base64.b64decode((raw / "depth-h.b64").read_text()), dtype=np.uint8).reshape(depth_h, depth_w)
    occ = np.where(h >= FLOOR_HEIGHT_CM, np.maximum(g, 1), 0).astype(np.uint8)
    save_png(Image.fromarray(occ), out / "occ.png")
    layout["occ"] = {"file": "occ.png", "scale": meta["depthScale"], "floor_cm": FLOOR_HEIGHT_CM}
    print(f"occ.png: {(out / 'occ.png').stat().st_size} bytes")

    (out / "layout.json").write_text(json.dumps(layout, separators=(",", ":"), sort_keys=True))

    # ---- manifest ----------------------------------------------------------------------------
    files = {}
    for path in sorted(out.glob("*")):
        if path.name == "manifest.json" or not path.is_file():
            continue
        files[path.name] = {"sha256": sha256(path), "size": path.stat().st_size}
    digest = hashlib.sha256("".join(f"{name}:{info['sha256']}\n" for name, info in files.items()).encode()).hexdigest()
    manifest = {"schema": SCHEMA, "version": digest[:12], "files": files}
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1, sort_keys=True) + "\n")
    total = sum(info["size"] for info in files.values())
    print(f"{len(files)} files, {total / 1024:.0f} KB, version {manifest['version']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
