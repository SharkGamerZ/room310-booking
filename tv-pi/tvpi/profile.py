"""The `--profile` meter: frames, pixels and CPU of one run, printed when it ends."""
import time
from typing import Sequence, Tuple


def _union_area(boxes) -> int:
    """The area of a set of (left, top, right, bottom) boxes, overlaps counted once."""
    if not boxes:
        return 0
    edges = sorted({box[0] for box in boxes} | {box[2] for box in boxes})
    area = 0
    for left, right in zip(edges, edges[1:]):
        spans = sorted((box[1], box[3]) for box in boxes if box[0] <= left and box[2] >= right)
        covered, top, bottom = 0, None, None
        for start, end in spans:
            if top is None or start > bottom:
                if top is not None:
                    covered += bottom - top
                top, bottom = start, end
            else:
                bottom = max(bottom, end)
        if top is not None:
            covered += bottom - top
        area += (right - left) * covered
    return area


class Profile:
    """Counts what the display pushed while it ran.

    A frame with rectangles is a partial update (their union); an empty list is the full frame of a
    minute crossfade or a layout change. Pixels are clipped to the screen and overlapping rectangles
    are counted once (the scene merges them before flipping).
    """

    def __init__(self, seconds: float):
        self.seconds = seconds
        self.started = time.monotonic()
        self.cpu_start = time.process_time()
        self.frames = 0
        self.pixels = 0
        self.full_frames = 0
        self.size = (1280, 1024)

    def frame(self, rects: Sequence, size: Tuple[int, int]) -> None:
        self.frames += 1
        width, height = size
        self.size = (width, height)
        if not rects:
            self.pixels += width * height
            self.full_frames += 1
            return
        boxes = []
        for rect in rects:
            left, top = max(0, rect.x), max(0, rect.y)
            right, bottom = min(width, rect.right), min(height, rect.bottom)
            if right > left and bottom > top:
                boxes.append((left, top, right, bottom))
        self.pixels += _union_area(boxes)

    def elapsed(self) -> float:
        return max(1e-9, time.monotonic() - self.started)

    def summary(self, rss: float, peak_rss: float) -> str:
        elapsed = self.elapsed()
        fps = self.frames / elapsed
        pixels = self.pixels / elapsed
        full = pixels / (self.size[0] * self.size[1])
        cpu = time.process_time() - self.cpu_start
        return (
            f"profile: {elapsed:.1f} s, {fps:.1f} fps, {pixels:.0f} px/s "
            f"({full:.2f} full frames/s), {self.full_frames} full frames, "
            f"cpu {cpu:.2f} s, rss {rss:.1f} MB, peak {peak_rss:.1f} MB"
        )
