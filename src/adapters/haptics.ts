export type HapticKind = 'tap' | 'success' | 'error';

export function triggerHaptic(kind: HapticKind): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    if (kind === 'tap') navigator.vibrate(10);
    else if (kind === 'success') navigator.vibrate(16);
    else navigator.vibrate([24, 30, 24]);
  } catch {
    // Ignore unsupported mobile browsers.
  }
}
