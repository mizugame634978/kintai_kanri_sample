import { formatDuration, formatMinutesOfDay, weekdayLabel } from '@/domain/shared/time';
import type { AttendanceState, DayType } from '@/domain/attendance/types';

export const DAY_TYPE_LABELS: Record<DayType, string> = {
  workday: '出勤',
  holiday: '休日',
  paid_leave: '有給',
  half_leave: '半休',
  special_leave: '特別休暇',
  absence: '欠勤',
};

export const STATE_LABELS: Record<AttendanceState, string> = {
  not_started: '未出勤',
  working: '勤務中',
  on_break: '休憩中',
  finished: '退勤済み',
  leave: '休暇',
  absent: '欠勤',
};

export const REQUEST_STATUS_LABELS: Record<string, string> = {
  pending: '承認待ち',
  approved: '承認済み',
  rejected: '却下',
  cancelled: '取下げ',
};

export const LEAVE_TYPE_LABELS: Record<string, string> = {
  paid: '有給休暇',
  half_paid: '半休',
  special: '特別休暇',
  sick: '傷病休暇',
  compensatory: '代休',
};

/** 経過分を時刻表示にする。null は "—" */
export function timeOrDash(minutes: number | null): string {
  return minutes === null ? '—' : formatMinutesOfDay(minutes);
}

/** 稼働時間表示。0 は "—" */
export function durationOrDash(minutes: number): string {
  return minutes === 0 ? '—' : formatDuration(minutes);
}

/** 2026-04-01 -> 4/1(水) */
export function shortDate(date: string): string {
  const [, month = '', day = ''] = date.split('-');
  return `${Number(month)}/${Number(day)}(${weekdayLabel(date)})`;
}

/** 2026-04 -> 2026年4月 */
export function monthLabel(month: string): string {
  const [year = '', m = ''] = month.split('-');
  return `${year}年${Number(m)}月`;
}

/** 2026-04-01 -> 2026年4月1日(水) */
export function longDate(date: string): string {
  const [year = '', month = '', day = ''] = date.split('-');
  return `${year}年${Number(month)}月${Number(day)}日(${weekdayLabel(date)})`;
}

export { formatDuration, formatMinutesOfDay };
