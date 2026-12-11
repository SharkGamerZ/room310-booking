/** Tiny taps on phones that support them. Silent everywhere else. */
function reduced(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function buzz(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator && !reduced()) navigator.vibrate(pattern);
  } catch {
    // Not allowed here (no user gesture, or a browser that refuses): fine.
  }
}

export const haptics = {
  tick: () => buzz(6),
  select: () => buzz(10),
  success: () => buzz([10, 40, 14])
};
