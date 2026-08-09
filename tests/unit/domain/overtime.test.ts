import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OVERTIME_LIMITS,
  evaluateOvertimeCompliance,
  projectMonthlyOvertime,
} from '@/domain/overtime/agreement36';

const H = (hours: number) => hours * 60;

describe('evaluateOvertimeCompliance - 月間上限', () => {
  it('残業が上限に対して十分に余裕があれば問題なし', () => {
    const result = evaluateOvertimeCompliance({
      month: '2026-04',
      monthlyOvertimeMinutes: H(20),
      monthlyHolidayWorkMinutes: 0,
      trailingMonthsOvertimeMinutes: [],
      yearlyOvertimeMinutes: H(200),
      limits: DEFAULT_OVERTIME_LIMITS,
    });

    expect(result.level).toBe('ok');
    expect(result.violations).toEqual([]);
  });

  it('残業 45 時間超で警告レベルになる', () => {
    const result = evaluateOvertimeCompliance({
      month: '2026-04',
      monthlyOvertimeMinutes: H(50),
      monthlyHolidayWorkMinutes: 0,
      trailingMonthsOvertimeMinutes: [],
      yearlyOvertimeMinutes: H(200),
      limits: DEFAULT_OVERTIME_LIMITS,
    });

    expect(result.level).toBe('warning');
    expect(result.violations.map((v) => v.code)).toContain('MONTHLY_45H_EXCEEDED');
  });

  it('残業+休日労働が単月 100 時間以上なら違反', () => {
    const result = evaluateOvertimeCompliance({
      month: '2026-04',
      monthlyOvertimeMinutes: H(90),
      monthlyHolidayWorkMinutes: H(10),
      trailingMonthsOvertimeMinutes: [],
      yearlyOvertimeMinutes: H(300),
      limits: DEFAULT_OVERTIME_LIMITS,
    });

    expect(result.level).toBe('violation');
    expect(result.violations.map((v) => v.code)).toContain('SINGLE_MONTH_100H_EXCEEDED');
  });

  it('年間 720 時間超は違反', () => {
    const result = evaluateOvertimeCompliance({
      month: '2027-03',
      monthlyOvertimeMinutes: H(40),
      monthlyHolidayWorkMinutes: 0,
      trailingMonthsOvertimeMinutes: [],
      yearlyOvertimeMinutes: H(730),
      limits: DEFAULT_OVERTIME_LIMITS,
    });

    expect(result.level).toBe('violation');
    expect(result.violations.map((v) => v.code)).toContain('YEARLY_720H_EXCEEDED');
  });

  it('複数月平均 80 時間超は違反として検知する', () => {
    const result = evaluateOvertimeCompliance({
      month: '2026-06',
      monthlyOvertimeMinutes: H(85),
      monthlyHolidayWorkMinutes: 0,
      // 直近 2 ヶ月分（新しい順）
      trailingMonthsOvertimeMinutes: [H(85), H(85)],
      yearlyOvertimeMinutes: H(300),
      limits: DEFAULT_OVERTIME_LIMITS,
    });

    expect(result.level).toBe('violation');
    expect(result.violations.map((v) => v.code)).toContain('MULTI_MONTH_AVERAGE_80H_EXCEEDED');
  });

  it('年 6 回を超える 45 時間超過は違反', () => {
    const result = evaluateOvertimeCompliance({
      month: '2027-01',
      monthlyOvertimeMinutes: H(50),
      monthlyHolidayWorkMinutes: 0,
      trailingMonthsOvertimeMinutes: [],
      yearlyOvertimeMinutes: H(400),
      monthsOver45hInYear: 7,
      limits: DEFAULT_OVERTIME_LIMITS,
    });

    expect(result.violations.map((v) => v.code)).toContain('OVER_45H_MONTH_COUNT_EXCEEDED');
    expect(result.level).toBe('violation');
  });

  it('残業が上限の 80% を超えたら注意レベルになる', () => {
    const result = evaluateOvertimeCompliance({
      month: '2026-04',
      monthlyOvertimeMinutes: H(37),
      monthlyHolidayWorkMinutes: 0,
      trailingMonthsOvertimeMinutes: [],
      yearlyOvertimeMinutes: H(100),
      limits: DEFAULT_OVERTIME_LIMITS,
    });

    expect(result.level).toBe('caution');
    expect(result.usageRate).toBeCloseTo(37 / 45, 3);
  });
});

describe('projectMonthlyOvertime - 月末着地見込み', () => {
  it('経過営業日の実績から月末の残業見込みを算出する', () => {
    const projection = projectMonthlyOvertime({
      overtimeMinutesSoFar: H(20),
      elapsedWorkingDays: 10,
      totalWorkingDays: 20,
    });

    expect(projection.projectedOvertimeMinutes).toBe(H(40));
  });

  it('営業日が 0 の場合は 0 を返す', () => {
    const projection = projectMonthlyOvertime({
      overtimeMinutesSoFar: 0,
      elapsedWorkingDays: 0,
      totalWorkingDays: 20,
    });

    expect(projection.projectedOvertimeMinutes).toBe(0);
  });
});
