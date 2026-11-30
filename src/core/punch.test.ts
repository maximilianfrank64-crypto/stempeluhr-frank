import { describe, expect, it } from 'vitest';
import { at, hm } from '../test/helpers';
import {
  PunchError,
  autoCloseStale,
  endBreak,
  getStatus,
  normalizeShift,
  punchIn,
  punchOut,
} from './punch';
import { NO_ROUNDING } from './rounding';
import type { RoundingRules, Shift } from './types';

// The engine still supports rounding; the company app always passes NO_ROUNDING.
const rules: RoundingRules = {
  in: { mode: 'nearest', interval: 15 },
  out: { mode: 'nearest', interval: 15 },
  breakStart: { mode: 'off', interval: 5 },
  breakEnd: { mode: 'off', interval: 5 },
};
const plain = NO_ROUNDING;

/** A running break as older versions stored it. */
const withOpenBreak = (s: Shift, ms: number): Shift => ({
  ...s,
  breaks: [...s.breaks, { id: 'b', start: { raw: ms, rounded: ms }, end: null }],
});

describe('auto punch out at 23:59', () => {
  it('ends a forgotten shift at 23:59 of its day, ends the break, marks it', () => {
    let s = punchIn(undefined, at(2026, 10, 12, 7, 3), plain, 'x');
    s = withOpenBreak(s, at(2026, 10, 12, 12));
    expect(autoCloseStale(s, at(2026, 10, 12, 23, 59), plain)).toBeNull();
    const closed = autoCloseStale(s, at(2026, 10, 13, 6, 30), plain)!;
    expect(closed.end?.raw).toBe(at(2026, 10, 12, 23, 59));
    expect(closed.breaks[0]!.end?.raw).toBe(at(2026, 10, 12, 23, 59));
    expect(closed.autoClosed).toBe(true);
    expect(getStatus(closed)).toBe('off');
  });

  it('leaves finished shifts alone', () => {
    const s = punchOut(punchIn(undefined, at(2026, 10, 12, 7), plain), at(2026, 10, 12, 16), plain);
    expect(autoCloseStale(s, at(2026, 10, 14, 8), plain)).toBeNull();
  });
});

describe('punch state machine', () => {
  it('off → working → off', () => {
    expect(getStatus(undefined)).toBe('off');
    let s = punchIn(undefined, at(2026, 10, 14, 7, 47), rules, 'a');
    expect(getStatus(s)).toBe('working');
    expect(hm(s.start.rounded)).toBe('07:45');
    expect(hm(s.start.raw)).toBe('07:47');

    s = punchOut(s, at(2026, 10, 14, 15, 55), rules);
    expect(getStatus(s)).toBe('off');
    expect(hm(s.end!.rounded)).toBe('16:00');
    expect(hm(s.end!.raw)).toBe('15:55');
  });

  it('ends a break left running by an older version', () => {
    let s = punchIn(undefined, at(2026, 10, 14, 8, 0), plain);
    s = withOpenBreak(s, at(2026, 10, 14, 12, 0));
    expect(getStatus(s)).toBe('working');
    s = endBreak(s, at(2026, 10, 14, 12, 30), plain);
    expect(s.breaks[0]!.end!.raw).toBe(at(2026, 10, 14, 12, 30));
  });

  it('punching out during a break ends the break first', () => {
    let s = punchIn(undefined, at(2026, 10, 14, 8, 0), plain);
    s = withOpenBreak(s, at(2026, 10, 14, 12, 0));
    s = punchOut(s, at(2026, 10, 14, 12, 20), plain);
    expect(getStatus(s)).toBe('off');
    expect(s.breaks[0]!.end!.raw).toBe(at(2026, 10, 14, 12, 20));
    expect(s.end!.raw).toBe(at(2026, 10, 14, 12, 20));
  });

  it('rejects invalid transitions', () => {
    const s = punchIn(undefined, at(2026, 10, 14, 8, 0), plain);
    expect(() => punchIn(s, at(2026, 10, 14, 8, 1), plain)).toThrow(PunchError);
    expect(() => endBreak(s, at(2026, 10, 14, 8, 1), plain)).toThrow(PunchError);
    expect(() => punchOut(undefined, at(2026, 10, 14, 8, 1), plain)).toThrow(PunchError);
  });
});

describe('rounding that would invert times', () => {
  const upIn: RoundingRules = {
    in: { mode: 'up', interval: 15 },
    out: { mode: 'down', interval: 15 },
    breakStart: { mode: 'off', interval: 1 },
    breakEnd: { mode: 'off', interval: 1 },
  };

  it('clamps rounded end to rounded start (7:50 in ↑8:00, 7:55 out ↓7:45)', () => {
    let s = punchIn(undefined, at(2026, 10, 14, 7, 50), upIn);
    s = punchOut(s, at(2026, 10, 14, 7, 55), upIn);
    expect(hm(s.start.rounded)).toBe('08:00');
    expect(s.end!.rounded).toBe(s.start.rounded);
    // raw values stay as recorded
    expect(hm(s.end!.raw)).toBe('07:55');
  });

  it('clamps breaks into the rounded shift', () => {
    const s = punchIn(undefined, at(2026, 10, 14, 7, 50), upIn); // rounded 8:00
    const n = normalizeShift(withOpenBreak(s, at(2026, 10, 14, 7, 52))); // before rounded start
    expect(n.breaks[0]!.start.rounded).toBe(s.start.rounded);
    expect(n.breaks[0]!.start.raw).toBe(at(2026, 10, 14, 7, 52));
  });

  it('normalizeShift closes a dangling break at the shift end', () => {
    const base = punchIn(undefined, at(2026, 10, 14, 8, 0), plain);
    const withBreak = withOpenBreak(base, at(2026, 10, 14, 12, 0));
    const end = at(2026, 10, 14, 13);
    const n = normalizeShift({ ...withBreak, end: { raw: end, rounded: end } });
    expect(n.breaks[0]!.end!.raw).toBe(end);
  });
});

describe('overnight shifts', () => {
  it('handles a shift across midnight with rounding into the next day', () => {
    let s = punchIn(undefined, at(2026, 10, 14, 22, 3), rules);
    s = punchOut(s, at(2026, 10, 15, 5, 53), rules);
    expect(s.start.rounded).toBe(at(2026, 10, 14, 22, 0));
    expect(s.end!.rounded).toBe(at(2026, 10, 15, 6, 0));
  });
});
