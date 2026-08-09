import {
  MINUTES_PER_DAY,
  formatDuration,
  intersectMinutes,
  mergeIntervals,
  parseHHmm,
  toMinutesOfDay,
  totalMinutes,
} from '@/domain/shared/time';
import { roundBreakSpan, roundClockIn, roundClockOut } from './rounding';
import type {
  AttendanceState,
  AttendanceWarning,
  DailyAttendanceInput,
  DailyAttendanceResult,
  DayType,
  WorkRules,
} from './types';

const LEAVE_DAY_TYPES: DayType[] = ['paid_leave', 'special_leave'];
/** この時間を超える実労働は長時間労働として注意喚起する */
const LONG_WORK_THRESHOLD_MINUTES = 720;

/**
 * 1 日分の打刻から勤怠を計算する純粋関数。
 * DB や現在時刻に依存しないため、そのままユニットテストできる。
 */
export function calculateDailyAttendance(
  input: DailyAttendanceInput,
): DailyAttendanceResult {
  const { workDate, dayType, rules } = input;
  const unit = rules.roundingUnitMinutes;
  const warnings: AttendanceWarning[] = [];

  const rawClockIn =
    input.clockIn === null ? null : roundClockIn(toMinutesOfDay(workDate, input.clockIn), unit);
  const rawClockOut =
    input.clockOut === null
      ? null
      : roundClockOut(toMinutesOfDay(workDate, input.clockOut), unit);

  const hasOpenBreak = input.breaks.some((b) => b.end === null);
  const state = resolveState(dayType, rawClockIn, rawClockOut, hasOpenBreak);

  const empty = emptyResult(workDate, dayType, state, rawClockIn, rawClockOut);

  if (dayType === 'absence' || (LEAVE_DAY_TYPES.includes(dayType) && rawClockIn === null)) {
    return { ...empty, deemedWorkMinutes: deemedMinutesFor(dayType, rules) };
  }

  if (rawClockIn === null && rawClockOut === null) {
    return empty;
  }

  if (rawClockIn === null) {
    warnings.push(warn('MISSING_CLOCK_IN', '出勤打刻がありません', 'error'));
    return { ...empty, warnings };
  }

  if (rawClockOut === null) {
    warnings.push(warn('MISSING_CLOCK_OUT', '退勤打刻がありません', 'warning'));
    return { ...empty, warnings };
  }

  if (rawClockOut <= rawClockIn) {
    warnings.push(
      warn('INVALID_RECORD_ORDER', '退勤打刻が出勤打刻より前になっています', 'error'),
    );
    return { ...empty, warnings };
  }

  const totalStayMinutes = rawClockOut - rawClockIn;

  // 休憩を勤務時間内にクリップし、重なりをマージしてから合計する
  const breakIntervals = mergeIntervals(
    input.breaks
      .filter((b): b is { start: string; end: string } => b.end !== null)
      .map((b) => {
        const span = roundBreakSpan(
          toMinutesOfDay(workDate, b.start),
          toMinutesOfDay(workDate, b.end),
          unit,
        );
        return [
          Math.max(span.start, rawClockIn),
          Math.min(span.end, rawClockOut),
        ] as [number, number];
      }),
  );

  const breakMinutes = totalMinutes(breakIntervals);
  const actualWorkMinutes = Math.max(0, totalStayMinutes - breakMinutes);
  const workIntervals = subtractIntervals([rawClockIn, rawClockOut], breakIntervals);

  const nightWorkMinutes = calculateNightMinutes(workIntervals, rules);
  const isHoliday = dayType === 'holiday';

  const scheduledInsideMinutes = isHoliday
    ? 0
    : Math.min(actualWorkMinutes, rules.scheduledWorkMinutes);
  const statutoryOvertimeMinutes = isHoliday
    ? 0
    : Math.max(
        0,
        Math.min(actualWorkMinutes, rules.legalDailyWorkMinutes) - scheduledInsideMinutes,
      );
  const legalOvertimeMinutes = isHoliday
    ? 0
    : Math.max(0, actualWorkMinutes - rules.legalDailyWorkMinutes);
  const holidayWorkMinutes = isHoliday ? actualWorkMinutes : 0;

  const requiredBreakMinutes = requiredBreakFor(actualWorkMinutes, rules);
  if (breakMinutes < requiredBreakMinutes) {
    warnings.push(
      warn(
        'BREAK_SHORTAGE',
        `法定休憩が ${requiredBreakMinutes - breakMinutes} 分不足しています（必要 ${requiredBreakMinutes} 分）`,
        'error',
      ),
    );
  }

  let lateMinutes = 0;
  let earlyLeaveMinutes = 0;
  if (dayType === 'workday') {
    const scheduledStart = parseHHmm(rules.scheduledStartTime);
    const scheduledEnd = parseHHmm(rules.scheduledEndTime);
    lateMinutes = Math.max(0, rawClockIn - scheduledStart);
    earlyLeaveMinutes = Math.max(0, scheduledEnd - rawClockOut);

    if (lateMinutes > 0) {
      warnings.push(warn('LATE_ARRIVAL', `遅刻 ${formatDuration(lateMinutes)}`, 'warning'));
    }
    if (earlyLeaveMinutes > 0) {
      warnings.push(
        warn('EARLY_LEAVE', `早退 ${formatDuration(earlyLeaveMinutes)}`, 'warning'),
      );
    }
  }

  if (actualWorkMinutes > LONG_WORK_THRESHOLD_MINUTES) {
    warnings.push(
      warn(
        'LONG_WORK_DAY',
        `1 日の実労働が ${formatDuration(actualWorkMinutes)} に達しています`,
        'warning',
      ),
    );
  }

  return {
    workDate,
    dayType,
    state,
    clockInMinutes: rawClockIn,
    clockOutMinutes: rawClockOut,
    totalStayMinutes,
    breakMinutes,
    actualWorkMinutes,
    deemedWorkMinutes: deemedMinutesFor(dayType, rules),
    scheduledInsideMinutes,
    statutoryOvertimeMinutes,
    legalOvertimeMinutes,
    nightWorkMinutes,
    holidayWorkMinutes,
    lateMinutes,
    earlyLeaveMinutes,
    requiredBreakMinutes,
    warnings,
  };
}

function resolveState(
  dayType: DayType,
  clockIn: number | null,
  clockOut: number | null,
  hasOpenBreak: boolean,
): AttendanceState {
  if (dayType === 'absence') return 'absent';
  if (LEAVE_DAY_TYPES.includes(dayType) && clockIn === null) return 'leave';
  if (clockIn !== null && clockOut !== null) return 'finished';
  if (clockIn !== null && hasOpenBreak) return 'on_break';
  if (clockIn !== null) return 'working';
  return 'not_started';
}

/** 休暇によるみなし労働時間（月次集計で所定労働時間を満たすために使う） */
function deemedMinutesFor(dayType: DayType, rules: WorkRules): number {
  switch (dayType) {
    case 'paid_leave':
    case 'special_leave':
      return rules.scheduledWorkMinutes;
    case 'half_leave':
      return Math.round(rules.scheduledWorkMinutes / 2);
    default:
      return 0;
  }
}

/** 実労働時間に応じて法定で必要な休憩時間を求める */
function requiredBreakFor(actualWorkMinutes: number, rules: WorkRules): number {
  return rules.breakRules
    .filter((rule) => actualWorkMinutes > rule.overMinutes)
    .reduce((max, rule) => Math.max(max, rule.breakMinutes), 0);
}

/** 深夜時間帯（既定 22:00〜翌 5:00）と労働時間の重なりを求める */
function calculateNightMinutes(
  workIntervals: Array<[number, number]>,
  rules: WorkRules,
): number {
  const nightStart = parseHHmm(rules.nightStartTime);
  const nightEnd = parseHHmm(rules.nightEndTime);
  const spansMidnight = nightEnd <= nightStart;

  const windows: Array<[number, number]> = [];
  for (let day = -1; day <= 1; day += 1) {
    const base = day * MINUTES_PER_DAY;
    windows.push([
      base + nightStart,
      base + (spansMidnight ? MINUTES_PER_DAY + nightEnd : nightEnd),
    ]);
  }

  return workIntervals.reduce(
    (sum, work) => sum + windows.reduce((s, w) => s + intersectMinutes(work, w), 0),
    0,
  );
}

/** 区間から除外区間を差し引く */
function subtractIntervals(
  base: [number, number],
  excludes: Array<[number, number]>,
): Array<[number, number]> {
  let segments: Array<[number, number]> = [base];
  for (const [exStart, exEnd] of excludes) {
    const next: Array<[number, number]> = [];
    for (const [start, end] of segments) {
      if (exEnd <= start || exStart >= end) {
        next.push([start, end]);
        continue;
      }
      if (start < exStart) next.push([start, exStart]);
      if (exEnd < end) next.push([exEnd, end]);
    }
    segments = next;
  }
  return segments;
}

function warn(
  code: AttendanceWarning['code'],
  message: string,
  severity: AttendanceWarning['severity'],
): AttendanceWarning {
  return { code, message, severity };
}

function emptyResult(
  workDate: string,
  dayType: DayType,
  state: AttendanceState,
  clockInMinutes: number | null,
  clockOutMinutes: number | null,
): DailyAttendanceResult {
  return {
    workDate,
    dayType,
    state,
    clockInMinutes,
    clockOutMinutes,
    totalStayMinutes: 0,
    breakMinutes: 0,
    actualWorkMinutes: 0,
    deemedWorkMinutes: 0,
    scheduledInsideMinutes: 0,
    statutoryOvertimeMinutes: 0,
    legalOvertimeMinutes: 0,
    nightWorkMinutes: 0,
    holidayWorkMinutes: 0,
    lateMinutes: 0,
    earlyLeaveMinutes: 0,
    requiredBreakMinutes: 0,
    warnings: [],
  };
}
