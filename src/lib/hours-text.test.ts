import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DAY_END_HOUR, DAY_START_HOUR } from '../../worker/rules';
import { openingHoursText } from './hours-text';

describe('opening hours in the UI text', () => {
  it('come from the rules (07:00–19:00)', () => {
    expect(openingHoursText()).toBe('07:00–19:00');
    expect([DAY_START_HOUR, DAY_END_HOUR]).toEqual([7, 19]);
  });

  it('are not hard-coded as 08:00 or 20:00 anywhere in the page code', () => {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (name === 'room3d' || name === 'RoomView.svelte') continue;
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(svelte|ts)$/.test(name) && !/\.test\.ts$/.test(name)) files.push(path);
      }
    };
    walk(join(__dirname, '..'));
    const offenders = files.filter((file) => /\b(08:00|20:00)\b/.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
