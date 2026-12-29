import type { GeoResult, Shift } from './types';

/** What the browser says about the location permission; 'unknown' = it cannot tell. */
export type LocationPermission = PermissionState | 'unknown';

/** null = fine; 'ask' = a tap can still open the phone's question; 'blocked' = only the phone settings help. */
export type LocationHint = null | 'ask' | 'blocked';

export type Phone = 'ios' | 'android' | 'other';

const hasFix = (g: GeoResult | undefined | null) => !!g && 'lat' in g;

/** The location result of the newest punch that has one. */
export function lastPunchLocation(shifts: Shift[]): GeoResult | undefined {
  for (let i = shifts.length - 1; i >= 0; i--) {
    const s = shifts[i]!;
    const result = s.endLocation ?? s.startLocation;
    if (result) return result;
  }
  return undefined;
}

/**
 * Should the home screen say that the location is off? `check` is a test the
 * user just ran and beats the last punch. A timeout is only bad reception
 * (cellar, thick walls), nothing the user could switch on.
 */
export function locationHint(
  permission: LocationPermission,
  lastPunch: GeoResult | undefined,
  check: GeoResult | null,
): LocationHint {
  if (permission === 'denied') return 'blocked';
  if (check) {
    if (hasFix(check)) return null;
    if ('error' in check && check.error !== 'timeout') return 'blocked';
  }
  if (hasFix(lastPunch)) return null;
  if (permission === 'prompt') return 'ask';
  if (lastPunch && 'error' in lastPunch && lastPunch.error !== 'timeout') return 'blocked';
  return null;
}

/** Which phone's instructions to show (iPads pretend to be a Mac, but have touch). */
export function detectPhone(userAgent: string, maxTouchPoints = 0): Phone {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return 'ios';
  if (/Macintosh/i.test(userAgent) && maxTouchPoints > 1) return 'ios';
  if (/Android/i.test(userAgent)) return 'android';
  return 'other';
}
