import { describe, expect, it, vi } from 'vitest';
import {
  BuildWatch,
  MIN_RELOAD_GAP_MS,
  RELOAD_DELAY_MAX_MS,
  RELOAD_DELAY_MIN_MS,
  RELOAD_STAMP_KEY,
  isTyping,
  reloadDelay,
  shouldReload,
  type ReloadEnv
} from './reload';

const OWN = 'a'.repeat(40);
const NEW = 'b'.repeat(40);

describe('shouldReload', () => {
  const base = { own: OWN, live: NEW, now: 1_000_000, lastReloadAt: null, typing: false };

  it('reloads when the live build differs', () => {
    expect(shouldReload(base)).toBe(true);
  });

  it('does not reload on an equal, empty or missing live build', () => {
    expect(shouldReload({ ...base, live: OWN })).toBe(false);
    expect(shouldReload({ ...base, live: '' })).toBe(false);
    expect(shouldReload({ ...base, live: undefined })).toBe(false);
    expect(shouldReload({ ...base, live: null })).toBe(false);
  });

  it('never reloads a page with no real stamp of its own', () => {
    expect(shouldReload({ ...base, own: 'dev' })).toBe(false);
    expect(shouldReload({ ...base, own: 'unknown' })).toBe(false);
    expect(shouldReload({ ...base, own: '' })).toBe(false);
  });

  it('keeps 10 minutes between two reloads', () => {
    const last = base.now - (MIN_RELOAD_GAP_MS - 1);
    expect(shouldReload({ ...base, lastReloadAt: last })).toBe(false);
    expect(shouldReload({ ...base, lastReloadAt: base.now - MIN_RELOAD_GAP_MS })).toBe(true);
  });

  it('does not reload while the code is being typed', () => {
    expect(shouldReload({ ...base, typing: true })).toBe(false);
  });
});

describe('reloadDelay', () => {
  it('stays within 5 to 30 seconds', () => {
    expect(reloadDelay(() => 0)).toBe(RELOAD_DELAY_MIN_MS);
    expect(reloadDelay(() => 0.999999)).toBeLessThan(RELOAD_DELAY_MAX_MS);
    expect(reloadDelay(() => 0.5)).toBe(17_500);
  });
});

describe('isTyping', () => {
  const doc = (tag: string | null, editable = false): Document =>
    ({ activeElement: tag ? { tagName: tag, isContentEditable: editable } : null }) as unknown as Document;

  it('is true while pairing or with a field focused', () => {
    expect(isTyping(doc(null), true)).toBe(true);
    expect(isTyping(doc('INPUT'), false)).toBe(true);
    expect(isTyping(doc('TEXTAREA'), false)).toBe(true);
    expect(isTyping(doc('DIV', true), false)).toBe(true);
  });

  it('is false with nothing focused', () => {
    expect(isTyping(doc(null), false)).toBe(false);
    expect(isTyping(doc('BODY'), false)).toBe(false);
  });
});

function fakeStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value)
  } as unknown as Storage;
}

function harness(over: Partial<ReloadEnv> = {}) {
  let clock = 5_000_000;
  const timers: { fn: () => void; ms: number }[] = [];
  const reload = vi.fn();
  const storage = fakeStorage();
  const env: ReloadEnv = {
    own: OWN,
    storage,
    now: () => clock,
    random: () => 0,
    reload,
    isTyping: () => false,
    setTimer: (fn, ms) => timers.push({ fn, ms }),
    clearTimer: () => timers.splice(0),
    ...over
  };
  const watch = new BuildWatch(env);
  return {
    watch,
    reload,
    timers,
    storage: env.storage,
    advance: (ms: number) => void (clock += ms),
    fire: () => timers.shift()?.fn()
  };
}

describe('BuildWatch', () => {
  it('reloads once, after the delay, and remembers it', () => {
    const h = harness();
    h.watch.check(NEW);
    expect(h.reload).not.toHaveBeenCalled();
    expect(h.timers).toHaveLength(1);
    expect(h.timers[0].ms).toBe(RELOAD_DELAY_MIN_MS);
    h.watch.check(NEW); // the next poll while waiting: no second timer
    expect(h.timers).toHaveLength(1);
    h.fire();
    expect(h.reload).toHaveBeenCalledTimes(1);
    expect(h.storage?.getItem(RELOAD_STAMP_KEY)).toBe('5000000');
  });

  it('does nothing on an equal or empty build', () => {
    const h = harness();
    h.watch.check(OWN);
    h.watch.check('');
    h.watch.check(undefined);
    expect(h.timers).toHaveLength(0);
  });

  it('respects the 10-minute guard of the previous page load', () => {
    const h = harness({ storage: fakeStorage({ [RELOAD_STAMP_KEY]: String(5_000_000 - 60_000) }) });
    h.watch.check(NEW);
    expect(h.timers).toHaveLength(0);
    h.advance(MIN_RELOAD_GAP_MS);
    h.watch.check(NEW);
    expect(h.timers).toHaveLength(1);
  });

  it('does not reload if typing starts during the wait', () => {
    let typing = false;
    const h = harness({ isTyping: () => typing });
    h.watch.check(NEW);
    typing = true;
    h.fire();
    expect(h.reload).not.toHaveBeenCalled();
    typing = false;
    h.watch.check(NEW); // the next poll tries again
    expect(h.timers).toHaveLength(1);
  });

  it('does not reload at all while typing', () => {
    const h = harness({ isTyping: () => true });
    h.watch.check(NEW);
    expect(h.timers).toHaveLength(0);
  });

  it('never reloads without usable sessionStorage (no loop guard)', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      }
    } as unknown as Storage;
    expect(harness({ storage: null }).timers).toHaveLength(0);
    const a = harness({ storage: null });
    a.watch.check(NEW);
    expect(a.timers).toHaveLength(0);
    const b = harness({ storage: blocked });
    b.watch.check(NEW);
    expect(b.timers).toHaveLength(0);
  });

  it('destroy cancels the pending reload', () => {
    const h = harness();
    h.watch.check(NEW);
    h.watch.destroy();
    expect(h.timers).toHaveLength(0);
  });
});
