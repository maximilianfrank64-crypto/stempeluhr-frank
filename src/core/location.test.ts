import { describe, expect, it } from 'vitest';
import { shift } from '../test/helpers';
import { detectPhone, lastPunchLocation, locationHint } from './location';
import type { GeoResult } from './types';

const fix: GeoResult = { lat: 48.7, lon: 9.1, accuracyM: 8, at: 1 };
const denied: GeoResult = { error: 'denied' };
const timeout: GeoResult = { error: 'timeout' };

describe('locationHint', () => {
  it('is quiet when the location works', () => {
    expect(locationHint('granted', fix, null)).toBeNull();
    expect(locationHint('unknown', fix, null)).toBeNull();
    expect(locationHint('prompt', fix, null)).toBeNull(); // iPhone "ask every time"
    expect(locationHint('granted', undefined, null)).toBeNull();
  });

  it('offers the question while the phone can still ask', () => {
    expect(locationHint('prompt', undefined, null)).toBe('ask');
    expect(locationHint('prompt', denied, null)).toBe('ask');
  });

  it('shows the instructions once it is refused or switched off', () => {
    expect(locationHint('denied', fix, null)).toBe('blocked');
    expect(locationHint('unknown', denied, null)).toBe('blocked');
    expect(locationHint('granted', { error: 'unavailable' }, null)).toBe('blocked');
    expect(locationHint('prompt', undefined, denied)).toBe('blocked');
  });

  it('believes a fresh check more than the last punch', () => {
    expect(locationHint('granted', denied, fix)).toBeNull();
    expect(locationHint('granted', fix, denied)).toBe('blocked');
  });

  it('does not blame the user for bad reception', () => {
    expect(locationHint('granted', timeout, null)).toBeNull();
    expect(locationHint('granted', undefined, timeout)).toBeNull();
  });
});

describe('lastPunchLocation', () => {
  it('takes the newest punch that has a result', () => {
    const a = { ...shift(1, 2), startLocation: fix, endLocation: denied };
    expect(lastPunchLocation([a])).toBe(denied);
    expect(lastPunchLocation([a, { ...shift(3, null), startLocation: fix }])).toBe(fix);
    expect(lastPunchLocation([a, shift(3, null)])).toBe(denied);
    expect(lastPunchLocation([])).toBeUndefined();
  });
});

describe('detectPhone', () => {
  it('tells the phones apart', () => {
    expect(detectPhone('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('ios');
    expect(detectPhone('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('ios');
    expect(detectPhone('Mozilla/5.0 (Linux; Android 15; Pixel 8)')).toBe('android');
    expect(detectPhone('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('other');
  });
});
