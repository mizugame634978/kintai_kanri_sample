import type { WorkRules } from './types';

/** 労働基準法の原則に沿った既定の就業規則 */
export const DEFAULT_WORK_RULES: WorkRules = {
  scheduledWorkMinutes: 480,
  scheduledStartTime: '09:00',
  scheduledEndTime: '18:00',
  roundingUnitMinutes: 1,
  legalDailyWorkMinutes: 480,
  legalWeeklyWorkMinutes: 2400,
  nightStartTime: '22:00',
  nightEndTime: '05:00',
  breakRules: [
    { overMinutes: 360, breakMinutes: 45 },
    { overMinutes: 480, breakMinutes: 60 },
  ],
  workdays: [1, 2, 3, 4, 5],
};

interface WorkSettingsLike {
  scheduledWorkMinutes: number;
  scheduledStartTime: string;
  scheduledEndTime: string;
  roundingUnitMinutes: number;
  legalDailyWorkMinutes: number;
  legalWeeklyWorkMinutes: number;
  nightStartTime: string;
  nightEndTime: string;
  breakRules: string;
  workdays: string;
}

/** DB の設定行を計算用の WorkRules に変換する。 */
export function toWorkRules(row: WorkSettingsLike): WorkRules {
  return {
    scheduledWorkMinutes: row.scheduledWorkMinutes,
    scheduledStartTime: row.scheduledStartTime,
    scheduledEndTime: row.scheduledEndTime,
    roundingUnitMinutes: row.roundingUnitMinutes,
    legalDailyWorkMinutes: row.legalDailyWorkMinutes,
    legalWeeklyWorkMinutes: row.legalWeeklyWorkMinutes,
    nightStartTime: row.nightStartTime,
    nightEndTime: row.nightEndTime,
    breakRules: safeParse(row.breakRules, DEFAULT_WORK_RULES.breakRules),
    workdays: safeParse(row.workdays, DEFAULT_WORK_RULES.workdays),
  };
}

function safeParse<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
