import { describe, expect, it } from 'vitest';
import { calculateDailyAttendance } from '@/domain/attendance/calculator';
import { summarizeMonth } from '@/domain/attendance/monthlySummary';
import { DEFAULT_WORK_RULES } from '@/domain/attendance/workRules';
import type { DailyAttendanceResult } from '@/domain/attendance/types';

const workday = (
  date: string,
  from: string,
  to: string,
  breaks: Array<[string, string]> = [['12:00', '13:00']],
): DailyAttendanceResult =>
  calculateDailyAttendance({
    workDate: date,
    dayType: 'workday',
    clockIn: `${date}T${from}:00`,
    clockOut: `${date}T${to}:00`,
    breaks: breaks.map(([s, e]) => ({ start: `${date}T${s}:00`, end: `${date}T${e}:00` })),
    rules: DEFAULT_WORK_RULES,
  });

const leaveDay = (date: string): DailyAttendanceResult =>
  calculateDailyAttendance({
    workDate: date,
    dayType: 'paid_leave',
    clockIn: null,
    clockOut: null,
    breaks: [],
    rules: DEFAULT_WORK_RULES,
  });

describe('summarizeMonth', () => {
  it('出勤日数と労働時間を合計する', () => {
    const days = [
      workday('2026-04-01', '09:00', '18:00'),
      workday('2026-04-02', '09:00', '18:00'),
      workday('2026-04-03', '09:00', '20:00'),
    ];

    const summary = summarizeMonth('2026-04', days);

    expect(summary.month).toBe('2026-04');
    expect(summary.workingDays).toBe(3);
    expect(summary.totalWorkMinutes).toBe(480 + 480 + 600);
    expect(summary.legalOvertimeMinutes).toBe(120);
  });

  it('有給取得日数を集計し、出勤日数には含めない', () => {
    const days = [
      workday('2026-04-01', '09:00', '18:00'),
      leaveDay('2026-04-02'),
      leaveDay('2026-04-03'),
    ];

    const summary = summarizeMonth('2026-04', days);

    expect(summary.workingDays).toBe(1);
    expect(summary.paidLeaveDays).toBe(2);
  });

  it('遅刻・早退の回数を数える', () => {
    const days = [
      workday('2026-04-01', '09:30', '18:00'),
      workday('2026-04-02', '09:00', '17:00'),
      workday('2026-04-03', '09:00', '18:00'),
    ];

    const summary = summarizeMonth('2026-04', days);

    expect(summary.lateCount).toBe(1);
    expect(summary.earlyLeaveCount).toBe(1);
    expect(summary.lateMinutes).toBe(30);
    expect(summary.earlyLeaveMinutes).toBe(60);
  });

  it('深夜労働・休日労働を区別して合計する', () => {
    const night = calculateDailyAttendance({
      workDate: '2026-04-06',
      dayType: 'workday',
      clockIn: '2026-04-06T20:00:00',
      clockOut: '2026-04-07T01:00:00',
      breaks: [],
      rules: DEFAULT_WORK_RULES,
    });
    const holiday = calculateDailyAttendance({
      workDate: '2026-04-04',
      dayType: 'holiday',
      clockIn: '2026-04-04T10:00:00',
      clockOut: '2026-04-04T15:00:00',
      breaks: [],
      rules: DEFAULT_WORK_RULES,
    });

    const summary = summarizeMonth('2026-04', [night, holiday]);

    expect(summary.nightWorkMinutes).toBe(180);
    expect(summary.holidayWorkMinutes).toBe(300);
    expect(summary.holidayWorkDays).toBe(1);
  });

  it('警告のある日を要対応日として抽出する', () => {
    const days = [
      workday('2026-04-01', '09:00', '18:00'),
      workday('2026-04-02', '09:00', '19:00', [['12:00', '12:30']]),
    ];

    const summary = summarizeMonth('2026-04', days);

    expect(summary.daysWithWarnings).toEqual(['2026-04-02']);
  });

  it('打刻がない日は集計対象から除外される', () => {
    const empty = calculateDailyAttendance({
      workDate: '2026-04-01',
      dayType: 'workday',
      clockIn: null,
      clockOut: null,
      breaks: [],
      rules: DEFAULT_WORK_RULES,
    });

    const summary = summarizeMonth('2026-04', [empty]);

    expect(summary.workingDays).toBe(0);
    expect(summary.totalWorkMinutes).toBe(0);
  });
});
