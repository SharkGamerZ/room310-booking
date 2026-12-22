import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FRAME_POLICY } from '../worker/frame-policy';

/**
 * public/_headers (Cloudflare Workers assets): long-lived immutable caching only for files whose name changes
 * with their content. Everything else keeps Cloudflare's default (max-age=0, must-revalidate, with an ETag).
 */
const ROOT = join(__dirname, '..');
const text = readFileSync(join(ROOT, 'public', '_headers'), 'utf8');

interface Rule {
  pattern: string;
  headers: string[];
}

const rules: Rule[] = [];
for (const line of text.split('\n')) {
  if (line.trim() === '' || line.trim().startsWith('#')) continue;
  if (/^\S/.test(line)) rules.push({ pattern: line.trim(), headers: [] });
  else rules[rules.length - 1]?.headers.push(line.trim());
}

/** Cloudflare's matching: `*` is a splat that also crosses slashes. */
function matches(pattern: string, path: string): boolean {
  const source = pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${source}$`).test(path);
}

function cacheControl(path: string): string[] {
  return rules.filter((rule) => matches(rule.pattern, path)).flatMap((rule) => rule.headers.filter((header) => /^Cache-Control:/i.test(header)));
}

function walk(dir: string, base = ''): string[] {
  return readdirSync(join(dir, base), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(dir, `${base}/${entry.name}`) : [`${base}/${entry.name}`]
  );
}

describe('public/_headers', () => {
  it('has a catch-all rule only for the three security headers (a Cache-Control there would be joined into the immutable ones)', () => {
    expect(rules.length).toBeGreaterThan(0);
    const catchAll = rules.filter((rule) => rule.pattern === '/*');
    expect(catchAll).toHaveLength(1);
    expect(catchAll[0].headers).toEqual([
      'X-Content-Type-Options: nosniff',
      'Referrer-Policy: strict-origin-when-cross-origin',
      `Content-Security-Policy: ${FRAME_POLICY}`
    ]);
  });

  it('sends nosniff, a referrer policy and one frame policy for every path, and never X-Frame-Options (the kiosk iframes /tv2d)', () => {
    const all = (path: string) => rules.filter((rule) => matches(rule.pattern, path)).flatMap((rule) => rule.headers);
    for (const path of ['/', '/index.html', '/tv2d', '/admin', '/assets/main-CSUvS0i6.js', '/room3d/habbo/room.glb', '/room3d/habbo/hashed/pack.3fa9c1d2.glb']) {
      expect(all(path), path).toEqual(expect.arrayContaining(['X-Content-Type-Options: nosniff', 'Referrer-Policy: strict-origin-when-cross-origin']));
      // Two policies would both apply (the stricter wins), so there is exactly one.
      expect(all(path).filter((header) => /^Content-Security-Policy:/i.test(header)), path).toEqual([`Content-Security-Policy: ${FRAME_POLICY}`]);
    }
    for (const rule of rules) {
      for (const header of rule.headers) expect(header).not.toMatch(/^X-Frame-Options/i);
    }
  });

  it('lets the site itself and the office screen shell frame it, nobody else, and restricts nothing else', () => {
    expect(FRAME_POLICY).toBe("frame-ancestors 'self' http://127.0.0.1:8080 http://localhost:8080");
  });

  it('makes only the content-hashed locations immutable', () => {
    const immutable = rules.filter((rule) => rule.headers.some((header) => /immutable/i.test(header))).map((rule) => rule.pattern);
    expect(immutable.sort()).toEqual(['/assets/*', '/room3d/habbo/hashed/*', '/room3d/hashed/*']);
  });

  it('gives every immutable rule exactly one Cache-Control of a year', () => {
    for (const rule of rules.filter((r) => r.pattern !== '/*')) {
      expect(rule.headers).toEqual(['Cache-Control: public, max-age=31536000, immutable']);
    }
  });

  it('leaves the room models and the pack on the default revalidation (no header, so the ETag default applies)', () => {
    for (const path of [
      '/room3d/habbo/room.glb',
      '/room3d/furniture.glb',
      '/room3d/habbo/characters.json',
      '/room3d/habbo/parts/pack.seated.bin',
      '/room3d/habbo/parts/index.slim.json',
      '/index.html',
      '/sw.js',
      '/version.json'
    ]) {
      expect(cacheControl(path), path).toEqual([]);
    }
  });

  it('a file under a hashed folder is immutable once, never merged with another rule', () => {
    expect(cacheControl('/room3d/habbo/hashed/pack.3fa9c1d2.glb')).toHaveLength(1);
    expect(cacheControl('/assets/main-CSUvS0i6.js')).toHaveLength(1);
  });

  it('every file in public/ that the rules make immutable carries a content hash in its name', () => {
    const files = walk(join(ROOT, 'public'));
    for (const file of files) {
      if (cacheControl(file).length === 0) continue;
      expect(file, `${file} is immutable but its name has no hash`).toMatch(/[.-][0-9a-zA-Z_-]{8,}\.[a-z0-9]+$/);
    }
  });

  it('the build output follows the same rule (dist is only checked when it exists)', () => {
    const dist = join(ROOT, 'dist');
    if (!existsSync(dist)) return;
    for (const file of walk(dist)) {
      if (!file.startsWith('/assets/')) continue;
      expect(file, `${file} in dist/assets has no content hash`).toMatch(/[.-][0-9a-zA-Z_-]{8,}\.[a-z0-9]+$/);
    }
  });
});
