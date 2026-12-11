/**
 * Diorama quality tiers: settings, the device guess, the saved choice and the
 * frame-time governor. Pure and tiny, so the renderer can import it for every
 * theme; the shaders and passes live in diorama-post.ts and load only when the
 * diorama is mounted.
 */

export type QualityTier = 'high' | 'medium' | 'low';
export type QualitySetting = QualityTier | 'auto';

export const QUALITY_TIERS: readonly QualityTier[] = ['high', 'medium', 'low'];
export const QUALITY_STORAGE_KEY = 'room310.quality';

export interface TierSettings {
  /** Upper bound for the device pixel ratio. */
  dprCap: number;
  /** MSAA samples of the scene target; 0 draws straight to the canvas. */
  samples: number;
  bloom: boolean;
  tiltShift: boolean;
}

export const TIER_SETTINGS: Record<QualityTier, TierSettings> = {
  high: { dprCap: 2, samples: 4, bloom: true, tiltShift: true },
  medium: { dprCap: 1.5, samples: 2, bloom: false, tiltShift: true },
  low: { dprCap: 1, samples: 0, bloom: false, tiltShift: false }
};

/**
 * Triangle budget of the diorama scene (stated in the C1 report): the room
 * glb stays under ROOM_TRIANGLE_BUDGET, each person under PERSON_TRIANGLE_BUDGET,
 * and a full room of ten people under SCENE_TRIANGLE_BUDGET.
 */
export const ROOM_TRIANGLE_BUDGET = 110_000;
export const PERSON_TRIANGLE_BUDGET = 8_000;
export const SCENE_TRIANGLE_BUDGET = 190_000;

export function parseQuality(value: string | null | undefined): QualitySetting {
  return value === 'high' || value === 'medium' || value === 'low' ? value : 'auto';
}

export interface DeviceHints {
  width: number;
  height: number;
  dpr: number;
  cores?: number;
  /** A touch-first device (phone or tablet). */
  coarsePointer?: boolean;
  saveData?: boolean;
  deviceMemory?: number;
}

/**
 * First guess for 'auto'. Phones start one tier down from desktops, weak
 * hardware (few cores, low memory, data saver) one more.
 */
export function pickInitialTier(hints: DeviceHints): QualityTier {
  let score = 2;
  if (hints.coarsePointer) {
    score -= 1;
  }
  if (hints.saveData) {
    score -= 1;
  }
  if (hints.cores !== undefined && hints.cores <= 4) {
    score -= 1;
  }
  if (hints.deviceMemory !== undefined && hints.deviceMemory <= 3) {
    score -= 1;
  }
  // A huge backing store (retina 4k) is expensive even on a good GPU.
  if (hints.width * hints.height * hints.dpr * hints.dpr > 8_000_000) {
    score -= 1;
  }
  return score >= 2 ? 'high' : score === 1 ? 'medium' : 'low';
}

export function readStoredQuality(
  storage: Pick<Storage, 'getItem'> | null = safeStorage()
): QualitySetting {
  try {
    return parseQuality(storage?.getItem(QUALITY_STORAGE_KEY));
  } catch {
    return 'auto';
  }
}

function safeStorage(): Pick<Storage, 'getItem'> | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Drops a tier when the recent frames are slow. Feed it the duration of every
 * frame drawn during a full-rate animation; it answers with the new tier when
 * the median of a window exceeds the budget. It never goes back up inside a
 * session, so the picture does not flicker between looks.
 */
export class QualityGovernor {
  private samples: number[] = [];

  constructor(
    private tier: QualityTier,
    private readonly windowSize = 24,
    private readonly budgetMs = 26
  ) {}

  get current(): QualityTier {
    return this.tier;
  }

  /** Returns the new tier when it dropped, else null. */
  feed(frameMs: number): QualityTier | null {
    if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 500) {
      return null;
    }
    this.samples.push(frameMs);
    if (this.samples.length < this.windowSize) {
      return null;
    }
    const sorted = [...this.samples].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    this.samples = [];
    if (median <= this.budgetMs) {
      return null;
    }
    const next = this.tier === 'high' ? 'medium' : this.tier === 'medium' ? 'low' : null;
    if (!next) {
      return null;
    }
    this.tier = next;
    return next;
  }

  /** Force a tier (the user's choice); resets the window. */
  set(tier: QualityTier): void {
    this.tier = tier;
    this.samples = [];
  }
}
