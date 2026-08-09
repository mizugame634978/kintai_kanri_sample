import { addMonths, diffDays } from '@/domain/shared/time';

/**
 * 年次有給休暇（労働基準法 39 条）のロジック。
 * 通常の労働者（週 5 日以上勤務）の法定付与日数を扱う。
 */

/** 継続勤務月数 -> 法定付与日数 */
const GRANT_TABLE: Array<{ months: number; days: number }> = [
  { months: 6, days: 10 },
  { months: 18, days: 11 },
  { months: 30, days: 12 },
  { months: 42, days: 14 },
  { months: 54, days: 16 },
  { months: 66, days: 18 },
  { months: 78, days: 20 },
];

/** 年 5 日の取得義務が発生する付与日数 */
export const MANDATORY_LEAVE_THRESHOLD_DAYS = 10;
/** 年 5 日の取得義務日数 */
export const MANDATORY_LEAVE_DAYS = 5;
/** 有給の時効（月） */
export const LEAVE_EXPIRY_MONTHS = 24;

/** 継続勤務月数に応じた法定付与日数を返す。 */
export function grantedDaysForServiceMonths(serviceMonths: number): number {
  let days = 0;
  for (const row of GRANT_TABLE) {
    if (serviceMonths >= row.months) {
      days = row.days;
    }
  }
  return days;
}

export interface GrantSchedule {
  grantDate: string;
  days: number;
  serviceMonths: number;
  expiresOn: string;
}

/** 入社日と基準日から、次回の有給付与予定を返す。 */
export function nextGrantSchedule(hireDate: string, asOf: string): GrantSchedule {
  for (let index = 0; index < 60; index += 1) {
    const serviceMonths = 6 + index * 12;
    const grantDate = addMonths(hireDate, serviceMonths);
    if (diffDays(asOf, grantDate) > 0) {
      return {
        grantDate,
        days: grantedDaysForServiceMonths(serviceMonths),
        serviceMonths,
        expiresOn: expiryOf(grantDate),
      };
    }
  }
  throw new Error('次回付与日を算出できませんでした');
}

/** 付与日から時効（2 年）の満了日を返す。 */
export function expiryOf(grantDate: string): string {
  const expiryStart = addMonths(grantDate, LEAVE_EXPIRY_MONTHS);
  // 付与日の 2 年後の前日までが有効
  return shiftDay(expiryStart, -1);
}

function shiftDay(date: string, days: number): string {
  const [y = '0', m = '1', d = '1'] = date.split('-');
  const t = Date.UTC(Number(y), Number(m) - 1, Number(d)) + days * 86_400_000;
  const dt = new Date(t);
  return [
    String(dt.getUTCFullYear()).padStart(4, '0'),
    String(dt.getUTCMonth() + 1).padStart(2, '0'),
    String(dt.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

export interface LeaveGrantLike {
  grantDate: string;
  expiresOn: string;
  days: number;
}

export interface LeaveBalanceInput {
  asOf: string;
  grants: LeaveGrantLike[];
  consumedDays: number;
}

export interface LeaveBalance {
  /** 有効な付与日数の合計 */
  grantedDays: number;
  /** 時効により消滅した日数 */
  expiredDays: number;
  consumedDays: number;
  remainingDays: number;
  /** 年 5 日取得義務に対する不足日数 */
  mandatoryShortfallDays: number;
}

/** 付与履歴と消化日数から有給残数を算出する。 */
export function calculateLeaveBalance(input: LeaveBalanceInput): LeaveBalance {
  const active = input.grants.filter((g) => diffDays(input.asOf, g.expiresOn) >= 0);
  const expired = input.grants.filter((g) => diffDays(input.asOf, g.expiresOn) < 0);

  const grantedDays = round1(active.reduce((sum, g) => sum + g.days, 0));
  const expiredDays = round1(expired.reduce((sum, g) => sum + g.days, 0));
  const remainingDays = round1(Math.max(0, grantedDays - input.consumedDays));

  const hasObligation = active.some((g) => g.days >= MANDATORY_LEAVE_THRESHOLD_DAYS);
  const mandatoryShortfallDays = hasObligation
    ? round1(Math.max(0, MANDATORY_LEAVE_DAYS - input.consumedDays))
    : 0;

  return {
    grantedDays,
    expiredDays,
    consumedDays: input.consumedDays,
    remainingDays,
    mandatoryShortfallDays,
  };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
