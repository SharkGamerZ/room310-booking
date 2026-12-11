import { describe, expect, it } from 'vitest';
import {
  PHONE_VIEW_KEY,
  lowEndDevice,
  rememberPhoneView,
  resolvePhoneView,
  storedPhoneView
} from './phone-view';

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => void data.delete(key),
    setItem: (key: string, value: string) => void data.set(key, value)
  };
}

const throwing = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  }
};

describe('phone view default', () => {
  it('opens the 3D room on a normal device with WebGL2', () => {
    expect(resolvePhoneView(memoryStorage(), {}, true)).toBe('room');
    expect(resolvePhoneView(memoryStorage(), { deviceMemory: 8 }, true)).toBe('room');
    expect(resolvePhoneView(memoryStorage(), { deviceMemory: 4 }, true)).toBe('room');
  });

  it('opens the plan on a low-memory or data-saving device', () => {
    expect(lowEndDevice({ deviceMemory: 2 })).toBe(true);
    expect(lowEndDevice({ deviceMemory: 3.5 })).toBe(true);
    expect(lowEndDevice({ connection: { saveData: true } })).toBe(true);
    expect(lowEndDevice({ deviceMemory: 8, connection: { saveData: false } })).toBe(false);
    expect(resolvePhoneView(memoryStorage(), { deviceMemory: 2 }, true)).toBe('plan');
    expect(resolvePhoneView(memoryStorage(), { connection: { saveData: true } }, true)).toBe('plan');
  });

  it('always opens the plan without WebGL2', () => {
    expect(resolvePhoneView(memoryStorage(), {}, false)).toBe('plan');
    expect(resolvePhoneView(memoryStorage({ [PHONE_VIEW_KEY]: 'room' }), {}, false)).toBe('plan');
  });

  it('keeps the last choice, also against the device default', () => {
    expect(resolvePhoneView(memoryStorage({ [PHONE_VIEW_KEY]: 'plan' }), {}, true)).toBe('plan');
    expect(resolvePhoneView(memoryStorage({ [PHONE_VIEW_KEY]: 'room' }), { deviceMemory: 2 }, true)).toBe('room');
  });

  it('ignores junk in storage and storage that throws', () => {
    expect(storedPhoneView(memoryStorage({ [PHONE_VIEW_KEY]: 'diorama' }))).toBeNull();
    expect(storedPhoneView(null)).toBeNull();
    expect(storedPhoneView(throwing)).toBeNull();
    expect(resolvePhoneView(throwing, {}, true)).toBe('room');
  });

  it('remembers a choice and survives blocked storage', () => {
    const storage = memoryStorage();
    rememberPhoneView(storage, 'plan');
    expect(storage.getItem(PHONE_VIEW_KEY)).toBe('plan');
    expect(() => rememberPhoneView(throwing, 'room')).not.toThrow();
    expect(() => rememberPhoneView(null, 'room')).not.toThrow();
  });
});
