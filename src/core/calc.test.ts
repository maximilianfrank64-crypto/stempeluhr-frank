import { describe, expect, it } from 'vitest';
import { HOUR, MIN, at, shift } from '../test/helpers';
import { autoBreakDeduction, calcShift, dayRuleDeductions, mergedLength } from './calc';

const opts = (now = at(2026, 10, 14, 20)) => ({ useRaw: false, now });

describe('calcShift', () => {
  it('net = gross - breaks', () => {
    const s = shift(at(2026, 10, 14, 8), at(2026, 10, 14, 17), [
      [at(2026, 10, 14, 12), at(2026, 10, 14, 12, 30)],
    ]);
    const c = calcShift(s, opts());
    expect(c.grossMs).toBe(9 * HOUR);
    expect(c.breakMs).toBe(30 * MIN);
    expect(c.netMs).toBe(8.5 * HOUR);
  });

  it('running shift and running break use now', () => {
    const s = shift(at(2026, 10, 14, 8), null, [[at(2026, 10, 14, 12), null]]);
    const c = calcShift(s, opts(at(2026, 10, 14, 12, 20)));
    expect(c.running).toBe(true);
    expect(c.grossMs).toBe(4 * HOUR + 20 * MIN);
    expect(c.breakMs).toBe(20 * MIN);
    expect(c.netMs).toBe(4 * HOUR);
  });

  it('uses raw times when asked', () => {
    const s = shift(at(2026, 10, 14, 8), at(2026, 10, 14, 16));
    s.start = { raw: at(2026, 10, 14, 7, 47), rounded: at(2026, 10, 14, 7, 45) };
    expect(calcShift(s, opts()).grossMs).toBe(8 * HOUR + 15 * MIN);
    expect(calcShift(s, { ...opts(), useRaw: true }).grossMs).toBe(8 * HOUR + 13 * MIN);
  });

  it('overlapping and out-of-range breaks are merged and clamped', () => {
    const s = shift(at(2026, 10, 14, 8), at(2026, 10, 14, 12), [
      [at(2026, 10, 14, 7), at(2026, 10, 14, 8, 30)], // starts before shift
      [at(2026, 10, 14, 8, 15), at(2026, 10, 14, 9)], // overlaps the first
      [at(2026, 10, 14, 11, 30), at(2026, 10, 14, 13)], // ends after shift
    ]);
    const c = calcShift(s, opts());
    expect(c.recordedBreakMs).toBe(60 * MIN + 30 * MIN);
    expect(c.netMs).toBe(4 * HOUR - 90 * MIN);
  });

  it('never negative', () => {
    const s = shift(at(2026, 10, 14, 8), at(2026, 10, 14, 8));
    expect(calcShift(s, opts()).netMs).toBe(0);
  });

  it('DST: an overnight shift across fall-back is 1h longer in real time', () => {
    // 2026-10-25 03:00 CEST → 02:00 CET
    const s = shift(at(2026, 10, 24, 22), at(2026, 10, 25, 6));
    expect(calcShift(s, opts(at(2026, 10, 26))).grossMs).toBe(9 * HOUR);
  });
});

describe('auto break', () => {
  const rule = { enabled: true, minutes: 30, afterHours: 6 };
  it('deducts the missing minimum only above the threshold', () => {
    expect(autoBreakDeduction(6 * HOUR, 0, rule)).toBe(0);
    expect(autoBreakDeduction(6 * HOUR + 1, 0, rule)).toBe(30 * MIN);
    expect(autoBreakDeduction(8 * HOUR, 20 * MIN, rule)).toBe(10 * MIN);
    expect(autoBreakDeduction(8 * HOUR, 45 * MIN, rule)).toBe(0);
    expect(autoBreakDeduction(8 * HOUR, 0, { ...rule, enabled: false })).toBe(0);
  });

  it('is applied in calcShift', () => {
    const s = shift(at(2026, 10, 14, 8), at(2026, 10, 14, 17), [
      [at(2026, 10, 14, 12), at(2026, 10, 14, 12, 10)],
    ]);
    const c = calcShift(s, { ...opts(), autoBreak: rule });
    expect(c.recordedBreakMs).toBe(10 * MIN);
    expect(c.autoBreakMs).toBe(20 * MIN);
    expect(c.netMs).toBe(8.5 * HOUR);
  });
});

describe('day break rule (from 2026-12-01)', () => {
  const now = at(2026, 12, 10);
  /** One closed shift on a December 2026 day, from 07:00. */
  const day = (d: number, h: number, mi = 0) => shift(at(2026, 12, d, 7), at(2026, 12, d, h, mi));
  const total = (list: ReturnType<typeof day>[]) =>
    [...dayRuleDeductions(list, true).values()].reduce((a, b) => a + b, 0);

  it('Monday to Thursday, only over 6 hours', () => {
    expect(total([day(1, 13)])).toBe(0); // Tuesday, exactly 6 h
    expect(total([day(1, 13, 1)])).toBe(30 * MIN);
    expect(total([day(3, 16)])).toBe(30 * MIN); // Thursday
    expect(total([day(7, 16)])).toBe(30 * MIN); // Monday
  });

  it('nothing on Friday, Saturday, Sunday', () => {
    expect(total([day(4, 16), day(5, 16), day(6, 16)])).toBe(0);
  });

  it('once per day, from the longest shift', () => {
    const a = shift(at(2026, 12, 1, 7), at(2026, 12, 1, 11));
    const b = shift(at(2026, 12, 1, 12), at(2026, 12, 1, 15));
    expect([...dayRuleDeductions([b, a], true)]).toEqual([[a.id, 30 * MIN]]);
  });

  it('leaves older days and running shifts alone', () => {
    expect(total([shift(at(2026, 11, 30, 7), at(2026, 11, 30, 16))])).toBe(0);
    const open = shift(at(2026, 12, 1, 7), null);
    expect(total([open])).toBe(0);
    expect(calcShift(open, { useRaw: true, now, dayDeductionMs: 30 * MIN }).breakMs).toBe(0);
  });

  it('ignores recorded breaks and the old setting', () => {
    const s = shift(at(2026, 12, 4, 7), at(2026, 12, 4, 16), [
      [at(2026, 12, 4, 12), at(2026, 12, 4, 13)],
    ]);
    const autoBreak = { enabled: true, minutes: 45, afterHours: 6 };
    const c = calcShift(s, { useRaw: true, now, autoBreak });
    expect(c.breakMs).toBe(0);
    expect(c.netMs).toBe(9 * HOUR);
  });
});

describe('mergedLength', () => {
  it('merges touching and nested intervals', () => {
    expect(
      mergedLength([
        { start: 0, end: 10 },
        { start: 10, end: 20 },
        { start: 2, end: 5 },
        { start: 30, end: 31 },
      ]),
    ).toBe(21);
  });
});
