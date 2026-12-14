import { describe, expect, it } from 'vitest';
import { INTRO_KEY, introDue } from './intro';
import { introSteps } from './intro-steps';

const store = (value: string | null) => ({ getItem: (key: string) => (key === INTRO_KEY ? value : null) });

describe('introDue', () => {
  it('is due on a first visit', () => {
    expect(introDue('', store(null))).toBe(true);
  });
  it('is not due once it was skipped or finished', () => {
    expect(introDue('', store('1'))).toBe(false);
  });
  it('is never due for a shared link', () => {
    expect(introDue('?d=2026-12-15', store(null))).toBe(false);
    expect(introDue('?h=14', store(null))).toBe(false);
    expect(introDue('?seat=4', store(null))).toBe(false);
  });
  it('is not due when the device cannot remember it', () => {
    expect(introDue('', null)).toBe(false);
    expect(introDue('', { getItem: () => { throw new Error('blocked'); } })).toBe(false);
  });
  it('?intro=1 replays it', () => {
    expect(introDue('?intro=1', store('1'))).toBe(true);
    expect(introDue('?intro=1', null)).toBe(true);
  });
});

describe('introSteps', () => {
  it('has 4 short steps, the first about booking', () => {
    for (const phone of [true, false]) {
      for (const seat of [null, 4]) {
        const steps = introSteps(phone, seat);
        expect(steps).toHaveLength(4);
        for (const step of steps) expect(step.text.split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(steps[0].text).toMatch(/free chair.*Book/);
      }
    }
  });
  it('names the seat of an owner on the last step', () => {
    expect(introSteps(true, 4)[3].text).toContain('Seat 4 is yours');
    expect(introSteps(true, null)[3].text).not.toContain('yours');
  });
});
