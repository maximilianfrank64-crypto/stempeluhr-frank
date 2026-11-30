import { dayKey } from './periods';
import { stampTime } from './rounding';
import type { AutoBreakSettings, Shift } from './types';

const HOUR = 3_600_000;
const MINUTE = 60_000;

/**
 * Company break rule, for shifts of days from `from` on: Monday to Thursday 30 unpaid
 * minutes once per day, only when the day's gross time is over 6 hours. Friday to Sunday
 * nothing. Recorded breaks and the old auto-break setting only count for earlier days.
 */
export const DAY_RULE = { from: '2026-12-01', minutes: 30, overHours: 6 };

/**
 * Deduction per shift id under DAY_RULE. Running shifts neither count nor get one.
 * Taken from the longest shift of the day (same length: the earlier one), like the office report.
 */
export function dayRuleDeductions(shifts: Shift[], useRaw: boolean): Map<string, number> {
  const days = new Map<string, { id: string; start: number; grossMs: number }[]>();
  for (const s of shifts) {
    if (!s.end) continue;
    const start = stampTime(s.start, useRaw);
    const day = dayKey(start);
    if (day < DAY_RULE.from) continue;
    const list = days.get(day) ?? [];
    list.push({ id: s.id, start, grossMs: Math.max(0, stampTime(s.end, useRaw) - start) });
    days.set(day, list);
  }

  const out = new Map<string, number>();
  for (const list of days.values()) {
    const weekday = new Date(list[0]!.start).getDay(); // 1 = Monday
    const total = list.reduce((sum, x) => sum + x.grossMs, 0);
    if (weekday < 1 || weekday > 4 || total <= DAY_RULE.overHours * HOUR) continue;
    let rest = DAY_RULE.minutes * MINUTE;
    for (const x of list.sort((a, b) => b.grossMs - a.grossMs || a.start - b.start)) {
      const take = Math.min(rest, x.grossMs);
      if (take > 0) out.set(x.id, take);
      rest -= take;
    }
  }
  return out;
}

export interface CalcOptions {
  /** Use raw clock times instead of rounded ones. */
  useRaw: boolean;
  /** "Now", used as the end of a running shift / break. */
  now: number;
  /** Only for days before DAY_RULE.from. */
  autoBreak?: AutoBreakSettings;
  /** This shift's share from dayRuleDeductions (days from DAY_RULE.from on). */
  dayDeductionMs?: number;
}

export interface Interval {
  start: number;
  end: number;
}

export interface ShiftCalc {
  start: number;
  /** Effective end (now for running shifts). */
  end: number;
  running: boolean;
  grossMs: number;
  /** Breaks actually recorded (clamped to the shift, overlaps merged). */
  recordedBreakMs: number;
  /** Automatic deduction (day rule, or the old auto-break setting). */
  autoBreakMs: number;
  /** recordedBreakMs + autoBreakMs */
  breakMs: number;
  netMs: number;
  breaks: Interval[];
}

/** Merge overlapping intervals and return total covered length. */
export function mergedLength(intervals: Interval[]): number {
  const sorted = intervals.filter((i) => i.end > i.start).sort((a, b) => a.start - b.start);
  let total = 0;
  let curStart = -Infinity;
  let curEnd = -Infinity;
  for (const i of sorted) {
    if (i.start > curEnd) {
      if (curEnd > curStart) total += curEnd - curStart;
      curStart = i.start;
      curEnd = i.end;
    } else {
      curEnd = Math.max(curEnd, i.end);
    }
  }
  if (curEnd > curStart) total += curEnd - curStart;
  return total;
}

/**
 * Automatic break rule: once a shift is longer than `afterHours`, the total
 * break must be at least `minutes`. Only the missing part is deducted, so
 * breaks you already logged count towards it (no double deduction).
 */
export function autoBreakDeduction(
  grossMs: number,
  recordedBreakMs: number,
  rule: AutoBreakSettings | undefined,
): number {
  if (!rule?.enabled) return 0;
  if (grossMs <= rule.afterHours * HOUR) return 0;
  return Math.max(0, rule.minutes * MINUTE - recordedBreakMs);
}

export function calcShift(shift: Shift, opts: CalcOptions): ShiftCalc {
  const running = shift.end === null;
  const start = stampTime(shift.start, opts.useRaw);
  const end = shift.end ? stampTime(shift.end, opts.useRaw) : Math.max(start, opts.now);
  const grossMs = Math.max(0, end - start);

  const dayRule = dayKey(start) >= DAY_RULE.from;

  const breaks: Interval[] = (dayRule ? [] : shift.breaks).map((b) => {
    const bs = Math.min(end, Math.max(start, stampTime(b.start, opts.useRaw)));
    const be = b.end ? stampTime(b.end, opts.useRaw) : opts.now;
    return { start: bs, end: Math.min(end, Math.max(bs, be)) };
  });
  const recordedBreakMs = Math.min(grossMs, mergedLength(breaks));
  const autoBreakMs = Math.min(
    grossMs - recordedBreakMs,
    dayRule
      ? running
        ? 0
        : (opts.dayDeductionMs ?? 0)
      : autoBreakDeduction(grossMs, recordedBreakMs, opts.autoBreak),
  );
  const breakMs = recordedBreakMs + autoBreakMs;
  return {
    start,
    end,
    running,
    grossMs,
    recordedBreakMs,
    autoBreakMs,
    breakMs,
    netMs: Math.max(0, grossMs - breakMs),
    breaks,
  };
}
