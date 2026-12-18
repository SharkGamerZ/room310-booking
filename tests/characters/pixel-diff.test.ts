import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { comparePanel, judge, parseWaivers, waiverFor } from '../../scripts/characters/pixel-diff.mjs';
import { decodePng, encodePng } from '../../scripts/characters/png.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(ROOT, 'scripts/characters/pixel-diff.mjs');
const BG: [number, number, number] = [0xf2, 0xef, 0xe6];

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  rgb: [number, number, number];
}

/** A background-coloured image with filled rectangles ("figure" pixels). */
function image(width: number, height: number, rects: Rect[]) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    data.set([BG[0], BG[1], BG[2], 255], i * 4);
  }
  for (const r of rects) {
    for (let y = r.y; y < r.y + r.h; y += 1) {
      for (let x = r.x; x < r.x + r.w; x += 1) {
        data.set([r.rgb[0], r.rgb[1], r.rgb[2], 255], (y * width + x) * 4);
      }
    }
  }
  return { width, height, data };
}

const FIGURE: Rect = { x: 20, y: 20, w: 60, h: 100, rgb: [40, 90, 60] };

describe('png codec', () => {
  it('round-trips pixels exactly and is deterministic', () => {
    const img = image(101, 141, [FIGURE]);
    const a = encodePng(img.width, img.height, img.data);
    const b = encodePng(img.width, img.height, img.data);
    expect(a.equals(b)).toBe(true);
    const back = decodePng(a);
    expect(back.width).toBe(101);
    expect(back.height).toBe(141);
    expect(Buffer.from(back.data).equals(Buffer.from(img.data))).toBe(true);
  });
});

describe('comparePanel and judge', () => {
  it('reports zero for identical images', () => {
    const a = image(100, 140, [FIGURE]);
    const m = comparePanel(a, image(100, 140, [FIGURE]), BG);
    expect(m.ratio).toBe(0);
    expect(m.cluster).toBe(0);
    expect(m.iou).toBe(1);
    expect(judge('room', m)).toEqual([]);
    expect(judge('sheet', m)).toEqual([]);
  });

  it('ignores differences of 16 or less per channel', () => {
    const a = image(100, 140, [FIGURE]);
    const b = image(100, 140, [{ ...FIGURE, rgb: [40 + 16, 90 - 16, 60] }]);
    expect(comparePanel(a, b, BG).diffPixels).toBe(0);
    const c = image(100, 140, [{ ...FIGURE, rgb: [40 + 17, 90, 60] }]);
    expect(comparePanel(a, c, BG).diffPixels).toBe(60 * 100);
  });

  it('measures ratio inside the union bounding box and the largest cluster', () => {
    const a = image(100, 140, [FIGURE]);
    // A 4 x 3 patch (12 px, one cluster) plus a separate 2 x 1 patch.
    const b = image(100, 140, [
      FIGURE,
      { x: 30, y: 30, w: 4, h: 3, rgb: [200, 30, 30] },
      { x: 60, y: 90, w: 2, h: 1, rgb: [200, 30, 30] }
    ]);
    const m = comparePanel(a, b, BG);
    expect(m.diffPixels).toBe(14);
    expect(m.cluster).toBe(12);
    expect(m.bboxArea).toBe(60 * 100);
    expect(m.ratio).toBeCloseTo(14 / 6000, 8);
    // 12 px cluster is allowed (<= 12), ratio 0.23 % is under 0.8 %.
    expect(judge('room', m)).toEqual([]);
  });

  it('fails a room panel whose cluster is 13 px', () => {
    const a = image(100, 140, [FIGURE]);
    const b = image(100, 140, [FIGURE, { x: 30, y: 30, w: 13, h: 1, rgb: [200, 30, 30] }]);
    const m = comparePanel(a, b, BG);
    expect(m.cluster).toBe(13);
    expect(judge('room', m).join(' ')).toContain('cluster 13');
  });

  it('fails a room panel above 0.8 % diff ratio even with small clusters', () => {
    const a = image(100, 140, [FIGURE]);
    // 50 single pixels in a checker pattern (diagonal neighbours would join, so use a stride of 2).
    const patches: Rect[] = [];
    for (let i = 0; i < 50; i += 1) {
      patches.push({ x: 22 + (i % 10) * 2, y: 22 + Math.floor(i / 10) * 2, w: 1, h: 1, rgb: [200, 30, 30] });
    }
    const m = comparePanel(a, image(100, 140, [FIGURE, ...patches]), BG);
    expect(m.diffPixels).toBe(50);
    expect(judge('room', m).join(' ')).toContain('diff ratio');
  });

  it('uses silhouette IoU for sheet panels', () => {
    const a = image(100, 140, [FIGURE]);
    // Figure shifted two pixels right: same colours, silhouettes mostly overlap.
    const b = image(100, 140, [{ ...FIGURE, x: FIGURE.x + 2 }]);
    const m = comparePanel(a, b, BG);
    expect(m.iou).toBeCloseTo((58 * 100) / (62 * 100), 6);
    expect(judge('sheet', m).join(' ')).toContain('IoU');
  });

  it('treats a size mismatch as a failure', () => {
    const m = comparePanel(image(100, 140, [FIGURE]), image(100, 150, [FIGURE]), BG);
    expect(m.sizeMismatch).toBe(true);
    expect(judge('sheet', m)).toEqual(['image sizes differ']);
  });
});

describe('waivers', () => {
  const text = `# Waivers

Example (above the heading, ignored):

    - seated/chiara/room-45: example [x]

## Waivers

- seated/francesco/room-45: sleeve edge [x]
- standing/desensi/*: tall shoulder row [ ]
- standing/taha/*: prefix rule [X]
`;

  it('reads only the ticked lines under the heading as accepted', () => {
    const waivers = parseWaivers(text);
    expect(waivers.map((w) => w.pattern)).toEqual(['seated/francesco/room-45', 'standing/desensi/*', 'standing/taha/*']);
    expect(waiverFor('seated/francesco/room-45', waivers)?.ticked).toBe(true);
    expect(waiverFor('seated/chiara/room-45', waivers)).toBeNull();
    expect(waiverFor('standing/desensi/face-front', waivers)?.ticked).toBe(false);
    expect(waiverFor('standing/taha/body-back', waivers)?.ticked).toBe(true);
  });

  it('every waiver in the shipped file gives a reason (migration tasks add theirs)', () => {
    const shipped = readFileSync(path.join(ROOT, 'docs/characters/migration-waivers.md'), 'utf8');
    for (const waiver of parseWaivers(shipped)) {
      expect(waiver.reason.length, waiver.pattern).toBeGreaterThan(10);
    }
  });
});

describe('pixel-diff command line', () => {
  const work = mkdtempSync(path.join(tmpdir(), 'pixel-diff-test-'));
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  function write(dir: string, id: string, img: ReturnType<typeof image>) {
    const file = path.join(dir, `${id}.png`);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, encodePng(img.width, img.height, img.data));
  }

  function run(args: string[]) {
    return spawnSync('node', [SCRIPT, ...args], { encoding: 'utf8', cwd: ROOT });
  }

  it('exits 0 for identical folders and writes strips, report and contact sheet', () => {
    const base = path.join(work, 'a/base');
    const next = path.join(work, 'a/new');
    const out = path.join(work, 'a/out');
    for (const dir of [base, next]) {
      write(dir, 'seated/francesco/room-45', image(100, 140, [FIGURE]));
      write(dir, 'standing/francesco/face-front', image(100, 140, [FIGURE]));
    }
    const result = run([base, next, '--out', out, '--waivers', path.join(work, 'none.md')]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('2 panels: 2 pass, 0 waived, 0 failing');
    expect(existsSync(path.join(out, 'francesco/seated-room-45.png'))).toBe(true);
    expect(existsSync(path.join(out, 'index.html'))).toBe(true);
    const report = JSON.parse(readFileSync(path.join(out, 'report.json'), 'utf8'));
    expect(report.summary).toEqual({ panels: 2, pass: 2, waived: 0, fail: 0 });
  });

  it('exits 1 for a differing panel, 0 once it is waived and ticked', () => {
    const base = path.join(work, 'b/base');
    const next = path.join(work, 'b/new');
    write(base, 'seated/francesco/room-45', image(100, 140, [FIGURE]));
    write(next, 'seated/francesco/room-45', image(100, 140, [FIGURE, { x: 30, y: 30, w: 20, h: 1, rgb: [200, 30, 30] }]));
    const out = path.join(work, 'b/out');
    const none = path.join(work, 'none.md');
    expect(run([base, next, '--out', out, '--waivers', none]).status).toBe(1);

    const unticked = path.join(work, 'unticked.md');
    writeFileSync(unticked, '## Waivers\n\n- seated/francesco/room-45: sleeve [ ]\n');
    expect(run([base, next, '--out', out, '--waivers', unticked]).status).toBe(1);

    const ticked = path.join(work, 'ticked.md');
    writeFileSync(ticked, '## Waivers\n\n- seated/francesco/room-45: sleeve [x]\n');
    const ok = run([base, next, '--out', out, '--waivers', ticked]);
    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain('1 waived');
  });

  it('fails a panel that has no new render and exits 2 on a missing folder', () => {
    const base = path.join(work, 'c/base');
    const next = path.join(work, 'c/new');
    write(base, 'seated/francesco/room-45', image(100, 140, [FIGURE]));
    mkdirSync(next, { recursive: true });
    expect(run([base, next, '--out', path.join(work, 'c/out'), '--waivers', path.join(work, 'none.md')]).status).toBe(1);
    expect(run([base, path.join(work, 'c/nope')]).status).toBe(2);
  });
});
