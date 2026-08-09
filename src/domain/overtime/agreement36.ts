/**
 * 36 協定（時間外労働の上限規制）の判定ロジック。
 *
 * 労働基準法 36 条の上限:
 *  - 原則: 月 45 時間・年 360 時間
 *  - 特別条項: 年 720 時間、単月 100 時間未満（休日労働含む）、
 *              複数月平均 80 時間以内（休日労働含む）、月 45 時間超は年 6 回まで
 */

export interface OvertimeLimits {
  /** 原則の月間上限（分） */
  monthlyPrincipleMinutes: number;
  /** 原則の年間上限（分） */
  yearlyPrincipleMinutes: number;
  /** 特別条項の年間上限（分） */
  yearlySpecialMinutes: number;
  /** 単月上限（休日労働含む・この値以上で違反）（分） */
  singleMonthCapMinutes: number;
  /** 複数月平均の上限（分） */
  multiMonthAverageMinutes: number;
  /** 月 45 時間超が許される年間回数 */
  maxMonthsOverPrinciple: number;
  /** 注意レベルに切り替える使用率 */
  cautionRate: number;
}

export const DEFAULT_OVERTIME_LIMITS: OvertimeLimits = {
  monthlyPrincipleMinutes: 45 * 60,
  yearlyPrincipleMinutes: 360 * 60,
  yearlySpecialMinutes: 720 * 60,
  singleMonthCapMinutes: 100 * 60,
  multiMonthAverageMinutes: 80 * 60,
  maxMonthsOverPrinciple: 6,
  cautionRate: 0.8,
};

export type ComplianceLevel = 'ok' | 'caution' | 'warning' | 'violation';

export type ComplianceCode =
  | 'MONTHLY_45H_EXCEEDED'
  | 'SINGLE_MONTH_100H_EXCEEDED'
  | 'MULTI_MONTH_AVERAGE_80H_EXCEEDED'
  | 'YEARLY_360H_EXCEEDED'
  | 'YEARLY_720H_EXCEEDED'
  | 'OVER_45H_MONTH_COUNT_EXCEEDED';

export interface ComplianceViolation {
  code: ComplianceCode;
  message: string;
  level: Exclude<ComplianceLevel, 'ok'>;
}

export interface OvertimeComplianceInput {
  month: string;
  /** 当月の法定外残業（分） */
  monthlyOvertimeMinutes: number;
  /** 当月の法定休日労働（分） */
  monthlyHolidayWorkMinutes: number;
  /** 直近の月の残業（新しい順、当月を含まない）。複数月平均の判定に使う */
  trailingMonthsOvertimeMinutes: number[];
  /** 年度累計の残業（分） */
  yearlyOvertimeMinutes: number;
  /** 年度内で月 45 時間を超えた回数 */
  monthsOver45hInYear?: number;
  limits?: OvertimeLimits;
}

export interface OvertimeComplianceResult {
  month: string;
  level: ComplianceLevel;
  /** 月間原則上限に対する使用率 */
  usageRate: number;
  /** 原則上限までの残り（分） */
  remainingMinutes: number;
  violations: ComplianceViolation[];
}

const LEVEL_ORDER: Record<ComplianceLevel, number> = {
  ok: 0,
  caution: 1,
  warning: 2,
  violation: 3,
};

export function evaluateOvertimeCompliance(
  input: OvertimeComplianceInput,
): OvertimeComplianceResult {
  const limits = input.limits ?? DEFAULT_OVERTIME_LIMITS;
  const violations: ComplianceViolation[] = [];

  const monthlyTotalWithHoliday =
    input.monthlyOvertimeMinutes + input.monthlyHolidayWorkMinutes;

  if (input.monthlyOvertimeMinutes > limits.monthlyPrincipleMinutes) {
    violations.push({
      code: 'MONTHLY_45H_EXCEEDED',
      level: 'warning',
      message: `月間残業が原則上限の ${toHours(limits.monthlyPrincipleMinutes)} 時間を超えています`,
    });
  }

  if (monthlyTotalWithHoliday >= limits.singleMonthCapMinutes) {
    violations.push({
      code: 'SINGLE_MONTH_100H_EXCEEDED',
      level: 'violation',
      message: `休日労働を含む単月の時間外労働が ${toHours(limits.singleMonthCapMinutes)} 時間以上です（36 協定違反）`,
    });
  }

  // 当月を含む 2〜6 ヶ月平均を順に確認する
  const series = [monthlyTotalWithHoliday, ...input.trailingMonthsOvertimeMinutes];
  for (let window = 2; window <= Math.min(6, series.length); window += 1) {
    const slice = series.slice(0, window);
    const average = slice.reduce((a, b) => a + b, 0) / window;
    if (average > limits.multiMonthAverageMinutes) {
      violations.push({
        code: 'MULTI_MONTH_AVERAGE_80H_EXCEEDED',
        level: 'violation',
        message: `直近 ${window} ヶ月平均が ${toHours(limits.multiMonthAverageMinutes)} 時間を超えています（36 協定違反）`,
      });
      break;
    }
  }

  if (input.yearlyOvertimeMinutes > limits.yearlySpecialMinutes) {
    violations.push({
      code: 'YEARLY_720H_EXCEEDED',
      level: 'violation',
      message: `年間残業が特別条項の上限 ${toHours(limits.yearlySpecialMinutes)} 時間を超えています（36 協定違反）`,
    });
  } else if (input.yearlyOvertimeMinutes > limits.yearlyPrincipleMinutes) {
    violations.push({
      code: 'YEARLY_360H_EXCEEDED',
      level: 'warning',
      message: `年間残業が原則上限の ${toHours(limits.yearlyPrincipleMinutes)} 時間を超えています`,
    });
  }

  if ((input.monthsOver45hInYear ?? 0) > limits.maxMonthsOverPrinciple) {
    violations.push({
      code: 'OVER_45H_MONTH_COUNT_EXCEEDED',
      level: 'violation',
      message: `月 45 時間超の月が年 ${limits.maxMonthsOverPrinciple} 回を超えています（36 協定違反）`,
    });
  }

  const usageRate =
    limits.monthlyPrincipleMinutes === 0
      ? 0
      : input.monthlyOvertimeMinutes / limits.monthlyPrincipleMinutes;

  let level: ComplianceLevel = violations.reduce<ComplianceLevel>(
    (worst, v) => (LEVEL_ORDER[v.level] > LEVEL_ORDER[worst] ? v.level : worst),
    'ok',
  );

  if (level === 'ok' && usageRate >= limits.cautionRate) {
    level = 'caution';
  }

  return {
    month: input.month,
    level,
    usageRate,
    remainingMinutes: Math.max(
      0,
      limits.monthlyPrincipleMinutes - input.monthlyOvertimeMinutes,
    ),
    violations,
  };
}

export interface OvertimeProjectionInput {
  overtimeMinutesSoFar: number;
  elapsedWorkingDays: number;
  totalWorkingDays: number;
}

/** 経過営業日の実績から月末着地の残業時間を線形に見積もる。 */
export function projectMonthlyOvertime(
  input: OvertimeProjectionInput,
): { projectedOvertimeMinutes: number } {
  if (input.elapsedWorkingDays <= 0 || input.totalWorkingDays <= 0) {
    return { projectedOvertimeMinutes: 0 };
  }
  const perDay = input.overtimeMinutesSoFar / input.elapsedWorkingDays;
  return {
    projectedOvertimeMinutes: Math.round(perDay * input.totalWorkingDays),
  };
}

function toHours(minutes: number): number {
  return Math.round(minutes / 60);
}
