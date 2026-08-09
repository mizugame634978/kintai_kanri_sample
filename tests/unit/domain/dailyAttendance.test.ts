import { describe, expect, it } from 'vitest';
import { calculateDailyAttendance } from '@/domain/attendance/calculator';
import { DEFAULT_WORK_RULES } from '@/domain/attendance/workRules';
import type { DailyAttendanceInput, WorkRules } from '@/domain/attendance/types';

const rules = (override: Partial<WorkRules> = {}): WorkRules => ({
  ...DEFAULT_WORK_RULES,
  ...override,
});

const input = (override: Partial<DailyAttendanceInput> = {}): DailyAttendanceInput => ({
  workDate: '2026-04-01',
  dayType: 'workday',
  clockIn: null,
  clockOut: null,
  breaks: [],
  rules: rules(),
  ...override,
});

describe('calculateDailyAttendance - 基本の勤務', () => {
  it('9:00-18:00 休憩1時間なら実労働8時間・残業なし', () => {
    const result = calculateDailyAttendance(
      input({
        clockIn: '2026-04-01T09:00:00',
        clockOut: '2026-04-01T18:00:00',
        breaks: [{ start: '2026-04-01T12:00:00', end: '2026-04-01T13:00:00' }],
      }),
    );

    expect(result.state).toBe('finished');
    expect(result.totalStayMinutes).toBe(540);
    expect(result.breakMinutes).toBe(60);
    expect(result.actualWorkMinutes).toBe(480);
    expect(result.scheduledInsideMinutes).toBe(480);
    expect(result.statutoryOvertimeMinutes).toBe(0);
    expect(result.legalOvertimeMinutes).toBe(0);
    expect(result.nightWorkMinutes).toBe(0);
    expect(result.holidayWorkMinutes).toBe(0);
    expect(result.lateMinutes).toBe(0);
    expect(result.earlyLeaveMinutes).toBe(0);
    expect(result.warnings).toEqual([]);
  });

  it('法定労働時間を超えた分は法定外残業になる', () => {
    const result = calculateDailyAttendance(
      input({
        clockIn: '2026-04-01T09:00:00',
        clockOut: '2026-04-01T20:00:00',
        breaks: [{ start: '2026-04-01T12:00:00', end: '2026-04-01T13:00:00' }],
      }),
    );

    expect(result.actualWorkMinutes).toBe(600);
    expect(result.scheduledInsideMinutes).toBe(480);
    expect(result.statutoryOvertimeMinutes).toBe(0);
    expect(result.legalOvertimeMinutes).toBe(120);
  });

  it('所定7時間の職場では所定超〜法定8時間までを法定内残業として区別する', () => {
    const result = calculateDailyAttendance(
      input({
        clockIn: '2026-04-01T09:00:00',
        clockOut: '2026-04-01T19:00:00',
        breaks: [{ start: '2026-04-01T12:00:00', end: '2026-04-01T13:00:00' }],
        rules: rules({
          scheduledWorkMinutes: 420,
          scheduledStartTime: '09:00',
          scheduledEndTime: '17:00',
        }),
      }),
    );

    expect(result.actualWorkMinutes).toBe(540);
    expect(result.scheduledInsideMinutes).toBe(420);
    expect(result.statutoryOvertimeMinutes).toBe(60);
    expect(result.legalOvertimeMinutes).toBe(60);
  });
});

describe('calculateDailyAttendance - 深夜労働', () => {
  it('22:00 以降の労働を深夜労働として集計する', () => {
    const result = calculateDailyAttendance(
      input({
        clockIn: '2026-04-01T20:00:00',
        clockOut: '2026-04-02T01:00:00',
      }),
    );

    expect(result.actualWorkMinutes).toBe(300);
    expect(result.nightWorkMinutes).toBe(180); // 22:00-25:00
  });

  it('深夜帯に含まれる休憩は深夜労働から除外する', () => {
    const result = calculateDailyAttendance(
      input({
        clockIn: '2026-04-01T21:00:00',
        clockOut: '2026-04-02T02:00:00',
        breaks: [{ start: '2026-04-01T23:00:00', end: '2026-04-01T23:30:00' }],
      }),
    );

    expect(result.actualWorkMinutes).toBe(270);
    expect(result.nightWorkMinutes).toBe(210); // 22:00-26:00 の 240 分 - 休憩 30 分
  });

  it('早朝 5:00 までの勤務も深夜労働に含める', () => {
    const result = calculateDailyAttendance(
      input({
        clockIn: '2026-04-01T04:00:00',
        clockOut: '2026-04-01T09:00:00',
      }),
    );

    expect(result.nightWorkMinutes).toBe(60); // 4:00-5:00
  });
});

describe('calculateDailyAttendance - 休日労働', () => {
  it('法定休日の勤務はすべて休日労働として集計し、残業には計上しない', () => {
    const result = calculateDailyAttendance(
      input({
        dayType: 'holiday',
        clockIn: '2026-04-04T10:00:00',
        clockOut: '2026-04-04T20:00:00',
        workDate: '2026-04-04',
        breaks: [{ start: '2026-04-04T12:00:00', end: '2026-04-04T13:00:00' }],
      }),
    );

    expect(result.actualWorkMinutes).toBe(540);
    expect(result.holidayWorkMinutes).toBe(540);
    expect(result.scheduledInsideMinutes).toBe(0);
    expect(result.legalOvertimeMinutes).toBe(0);
    expect(result.lateMinutes).toBe(0);
    expect(result.earlyLeaveMinutes).toBe(0);
  });
});

describe('calculateDailyAttendance - 遅刻・早退', () => {
  it('所定始業より遅い出勤は遅刻分を計上する', () => {
    const result = calculateDailyAttendance(
      input({
        clockIn: '2026-04-01T09:20:00',
        clockOut: '2026-04-01T18:00:00',
        breaks: [{ start: '2026-04-01T12:00:00', end: '2026-04-01T13:00:00' }],
      }),
    );

    expect(result.lateMinutes).toBe(20);
    expect(result.earlyLeaveMinutes).toBe(0);
    expect(result.warnings.map((w) => w.code)).toContain('LATE_ARRIVAL');
  });

  it('所定終業より早い退勤は早退分を計上する', () => {
    const result = calculateDailyAttendance(
      input({
        clockIn: '2026-04-01T09:00:00',
        clockOut: '2026-04-01T17:30:00',
        breaks: [{ start: '2026-04-01T12:00:00', end: '2026-04-01T13:00:00' }],
      }),
    );

    expect(result.earlyLeaveMinutes).toBe(30);
    expect(result.warnings.map((w) => w.code)).toContain('EARLY_LEAVE');
  });
});

describe('calculateDailyAttendance - 休憩の法定チェック', () => {
  it('労働 6 時間超で休憩 45 分未満なら休憩不足を警告する', () => {
    const result = calculateDailyAttendance(
      input({
        clockIn: '2026-04-01T09:00:00',
        clockOut: '2026-04-01T15:30:00',
      }),
    );

    expect(result.actualWorkMinutes).toBe(390);
    expect(result.requiredBreakMinutes).toBe(45);
    expect(result.warnings.map((w) => w.code)).toContain('BREAK_SHORTAGE');
  });

  it('労働 8 時間超では休憩 60 分が必要', () => {
    const result = calculateDailyAttendance(
      input({
        clockIn: '2026-04-01T09:00:00',
        clockOut: '2026-04-01T19:00:00',
        breaks: [{ start: '2026-04-01T12:00:00', end: '2026-04-01T12:30:00' }],
      }),
    );

    expect(result.requiredBreakMinutes).toBe(60);
    expect(result.warnings.map((w) => w.code)).toContain('BREAK_SHORTAGE');
  });

  it('労働 6 時間ちょうどでは休憩は不要', () => {
    const result = calculateDailyAttendance(
      input({
        clockIn: '2026-04-01T09:00:00',
        clockOut: '2026-04-01T15:00:00',
      }),
    );

    expect(result.requiredBreakMinutes).toBe(0);
    expect(result.warnings.map((w) => w.code)).not.toContain('BREAK_SHORTAGE');
  });
});

describe('calculateDailyAttendance - 打刻の状態と異常系', () => {
  it('打刻がない日は未出勤として扱う', () => {
    const result = calculateDailyAttendance(input());

    expect(result.state).toBe('not_started');
    expect(result.actualWorkMinutes).toBe(0);
    expect(result.clockInMinutes).toBeNull();
  });

  it('出勤のみの場合は勤務中となり、労働時間は確定しない', () => {
    const result = calculateDailyAttendance(
      input({ clockIn: '2026-04-01T09:00:00' }),
    );

    expect(result.state).toBe('working');
    expect(result.actualWorkMinutes).toBe(0);
    expect(result.warnings.map((w) => w.code)).toContain('MISSING_CLOCK_OUT');
  });

  it('休憩開始のみなら休憩中となる', () => {
    const result = calculateDailyAttendance(
      input({
        clockIn: '2026-04-01T09:00:00',
        breaks: [{ start: '2026-04-01T12:00:00', end: null }],
      }),
    );

    expect(result.state).toBe('on_break');
  });

  it('退勤が出勤より前の場合は不正打刻として警告し、労働時間を 0 にする', () => {
    const result = calculateDailyAttendance(
      input({
        clockIn: '2026-04-01T18:00:00',
        clockOut: '2026-04-01T09:00:00',
      }),
    );

    expect(result.actualWorkMinutes).toBe(0);
    expect(result.warnings.map((w) => w.code)).toContain('INVALID_RECORD_ORDER');
  });

  it('勤務時間外にはみ出した休憩は勤務時間内に丸め込む', () => {
    const result = calculateDailyAttendance(
      input({
        clockIn: '2026-04-01T09:00:00',
        clockOut: '2026-04-01T18:00:00',
        breaks: [{ start: '2026-04-01T08:00:00', end: '2026-04-01T09:30:00' }],
      }),
    );

    expect(result.breakMinutes).toBe(30);
    expect(result.actualWorkMinutes).toBe(510);
  });

  it('重複した休憩は二重に控除しない', () => {
    const result = calculateDailyAttendance(
      input({
        clockIn: '2026-04-01T09:00:00',
        clockOut: '2026-04-01T18:00:00',
        breaks: [
          { start: '2026-04-01T12:00:00', end: '2026-04-01T13:00:00' },
          { start: '2026-04-01T12:30:00', end: '2026-04-01T13:30:00' },
        ],
      }),
    );

    expect(result.breakMinutes).toBe(90);
    expect(result.actualWorkMinutes).toBe(450);
  });
});

describe('calculateDailyAttendance - 打刻丸め', () => {
  it('15 分丸め設定では出勤を早い側、退勤を遅い側に丸める', () => {
    const result = calculateDailyAttendance(
      input({
        clockIn: '2026-04-01T08:52:00',
        clockOut: '2026-04-01T18:07:00',
        rules: rules({ roundingUnitMinutes: 15 }),
      }),
    );

    expect(result.clockInMinutes).toBe(525); // 08:45
    expect(result.clockOutMinutes).toBe(1095); // 18:15
    expect(result.totalStayMinutes).toBe(570);
  });
});

describe('calculateDailyAttendance - 休暇日', () => {
  it('有給休暇の日は労働時間 0 で休暇状態になる', () => {
    const result = calculateDailyAttendance(input({ dayType: 'paid_leave' }));

    expect(result.state).toBe('leave');
    expect(result.actualWorkMinutes).toBe(0);
    expect(result.warnings).toEqual([]);
  });

  it('半休の日は所定の半分をみなし労働として扱う', () => {
    const result = calculateDailyAttendance(
      input({
        dayType: 'half_leave',
        clockIn: '2026-04-01T13:00:00',
        clockOut: '2026-04-01T18:00:00',
      }),
    );

    expect(result.actualWorkMinutes).toBe(300);
    expect(result.deemedWorkMinutes).toBe(240);
    expect(result.state).toBe('finished');
  });
});
