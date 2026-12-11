import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startLiveUpdates } from './live';

function setup(options: { versions?: number[]; fail?: boolean } = {}) {
  let version = options.versions?.[0] ?? 1;
  let visible = true;
  let failing = options.fail ?? false;
  const fetchVersion = vi.fn(async () => {
    if (failing) throw new Error('down');
    return version;
  });
  let wake: () => void = () => undefined;
  const unsubscribe = vi.fn();
  const onChange = vi.fn();
  const stop = startLiveUpdates(onChange, {
    fetchVersion,
    isVisible: () => visible,
    subscribe: (handler) => {
      wake = handler;
      return unsubscribe;
    },
    random: () => 0.5 // no jitter
  });
  return {
    fetchVersion,
    onChange,
    stop,
    unsubscribe,
    setVersion: (next: number) => {
      version = next;
    },
    setVisible: (next: boolean) => {
      visible = next;
    },
    setFailing: (next: boolean) => {
      failing = next;
    },
    wake: () => wake()
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('startLiveUpdates', () => {
  it('asks at once, then every 10 seconds, and does not report the baseline', async () => {
    const live = setup();
    await vi.advanceTimersByTimeAsync(0);
    expect(live.fetchVersion).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(live.fetchVersion).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(live.fetchVersion).toHaveBeenCalledTimes(5);
    expect(live.onChange).not.toHaveBeenCalled();
    live.stop();
  });

  it('calls onChange once per change with the new version', async () => {
    const live = setup();
    await vi.advanceTimersByTimeAsync(10_000);
    live.setVersion(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(live.onChange).toHaveBeenCalledTimes(1);
    expect(live.onChange).toHaveBeenCalledWith(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(live.onChange).toHaveBeenCalledTimes(1);
    live.stop();
  });

  it('adds jitter of at most 20 percent', async () => {
    let value = 0;
    const fetchVersion = vi.fn(async () => 1);
    const stop = startLiveUpdates(() => undefined, {
      fetchVersion,
      isVisible: () => true,
      subscribe: () => () => undefined,
      random: () => value
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchVersion).toHaveBeenCalledTimes(1);
    // random 0 -> factor 0.8 -> 8 000 ms
    await vi.advanceTimersByTimeAsync(7_900);
    expect(fetchVersion).toHaveBeenCalledTimes(1);
    value = 0.999; // used for the delay after the next request
    await vi.advanceTimersByTimeAsync(200);
    expect(fetchVersion).toHaveBeenCalledTimes(2);
    // factor about 1.2 -> 12 000 ms
    await vi.advanceTimersByTimeAsync(11_800);
    expect(fetchVersion).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(300);
    expect(fetchVersion).toHaveBeenCalledTimes(3);
    stop();
  });

  it('never asks while the page is hidden, and asks at once when it is back', async () => {
    const live = setup();
    await vi.advanceTimersByTimeAsync(0);
    expect(live.fetchVersion).toHaveBeenCalledTimes(1);
    live.setVisible(false);
    live.wake(); // visibilitychange to hidden
    await vi.advanceTimersByTimeAsync(120_000);
    expect(live.fetchVersion).toHaveBeenCalledTimes(1);
    live.setVersion(7);
    live.setVisible(true);
    live.wake();
    await vi.advanceTimersByTimeAsync(0);
    expect(live.fetchVersion).toHaveBeenCalledTimes(2);
    expect(live.onChange).toHaveBeenCalledWith(7);
    live.stop();
  });

  it('a timer that fires while hidden does not ask', async () => {
    const live = setup();
    await vi.advanceTimersByTimeAsync(0);
    live.setVisible(false); // no event: the next timer finds the page hidden
    await vi.advanceTimersByTimeAsync(60_000);
    expect(live.fetchVersion).toHaveBeenCalledTimes(1);
    live.stop();
  });

  it('two wake-ups in the same second make one request', async () => {
    const live = setup();
    await vi.advanceTimersByTimeAsync(11_500);
    const before = live.fetchVersion.mock.calls.length;
    live.wake();
    live.wake();
    live.wake();
    await vi.advanceTimersByTimeAsync(0);
    expect(live.fetchVersion.mock.calls.length).toBe(before + 1);
    live.stop();
  });

  it('slows to 30 seconds after 5 quiet minutes and speeds up on a change', async () => {
    const live = setup();
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 1_000);
    const calls = live.fetchVersion.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    // 30 s steps: two requests in the next minute, not six.
    expect(live.fetchVersion.mock.calls.length - calls).toBe(2);
    live.setVersion(9);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(live.onChange).toHaveBeenCalledWith(9);
    const after = live.fetchVersion.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(live.fetchVersion.mock.calls.length - after).toBe(6);
    live.stop();
  });

  it('coming back to the page counts as activity and leaves the slow mode', async () => {
    const live = setup();
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    live.wake();
    await vi.advanceTimersByTimeAsync(0);
    const calls = live.fetchVersion.mock.calls.length;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(live.fetchVersion.mock.calls.length - calls).toBe(3);
    live.stop();
  });

  it('backs off after failures and recovers', async () => {
    const live = setup({ fail: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(live.fetchVersion).toHaveBeenCalledTimes(1);
    // first failure: 20 s, second: 40 s, then capped at 60 s
    await vi.advanceTimersByTimeAsync(19_000);
    expect(live.fetchVersion).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_100);
    expect(live.fetchVersion).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(39_000);
    expect(live.fetchVersion).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_100);
    expect(live.fetchVersion).toHaveBeenCalledTimes(3);
    live.setFailing(false);
    await vi.advanceTimersByTimeAsync(60_100);
    expect(live.fetchVersion).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(10_100);
    expect(live.fetchVersion).toHaveBeenCalledTimes(5); // back to 10 s
    live.stop();
  });

  it('stops for good: no timer, no listener', async () => {
    const live = setup();
    await vi.advanceTimersByTimeAsync(10_000);
    live.stop();
    const calls = live.fetchVersion.mock.calls.length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(live.fetchVersion.mock.calls.length).toBe(calls);
    expect(live.unsubscribe).toHaveBeenCalledTimes(1);
    live.wake();
    await vi.advanceTimersByTimeAsync(0);
    expect(live.fetchVersion.mock.calls.length).toBe(calls);
  });

  it('stops at the daily cap', async () => {
    const fetchVersion = vi.fn(async () => 1);
    const stop = startLiveUpdates(() => undefined, {
      fetchVersion,
      isVisible: () => true,
      subscribe: () => () => undefined,
      random: () => 0.5,
      maxPollsPerDay: 5
    });
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fetchVersion).toHaveBeenCalledTimes(5);
    stop();
  });
});
