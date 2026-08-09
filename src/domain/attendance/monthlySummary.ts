import type { DailyAttendanceResult } from './types';

export interface MonthlySummary {
  month: string;
  /** 実際に勤務した日数 */
  workingDays: number;
  /** 休日出勤した日数 */
  holidayWorkDays: number;
  /** 有給休暇の取得日数（半休は 0.5 日） */
  paidLeaveDays: number;
  /** 特別休暇の取得日数 */
  specialLeaveDays: number;
  /** 欠勤日数 */
  absenceDays: number;
  totalStayMinutes: number;
  totalBreakMinutes: number;
  /** 実労働時間の合計 */
  totalWorkMinutes: number;
  scheduledInsideMinutes: number;
  statutoryOvertimeMinutes: number;
  legalOvertimeMinutes: number;
  nightWorkMinutes: number;
  holidayWorkMinutes: number;
  lateCount: number;
  lateMinutes: number;
  earlyLeaveCount: number;
  earlyLeaveMinutes: number;
  /** 警告のある日付（要対応） */
  daysWithWarnings: string[];
}

/** 日次計算結果の配列から月次サマリを組み立てる。 */
export function summarizeMonth(
  month: string,
  days: DailyAttendanceResult[],
): MonthlySummary {
  const summary: MonthlySummary = {
    month,
    workingDays: 0,
    holidayWorkDays: 0,
    paidLeaveDays: 0,
    specialLeaveDays: 0,
    absenceDays: 0,
    totalStayMinutes: 0,
    totalBreakMinutes: 0,
    totalWorkMinutes: 0,
    scheduledInsideMinutes: 0,
    statutoryOvertimeMinutes: 0,
    legalOvertimeMinutes: 0,
    nightWorkMinutes: 0,
    holidayWorkMinutes: 0,
    lateCount: 0,
    lateMinutes: 0,
    earlyLeaveCount: 0,
    earlyLeaveMinutes: 0,
    daysWithWarnings: [],
  };

  for (const day of days) {
    const worked = day.actualWorkMinutes > 0;

    if (worked) {
      summary.workingDays += day.dayType === 'holiday' ? 0 : 1;
      summary.holidayWorkDays += day.dayType === 'holiday' ? 1 : 0;
    }

    switch (day.dayType) {
      case 'paid_leave':
        summary.paidLeaveDays += 1;
        break;
      case 'half_leave':
        summary.paidLeaveDays += 0.5;
        break;
      case 'special_leave':
        summary.specialLeaveDays += 1;
        break;
      case 'absence':
        summary.absenceDays += 1;
        break;
      default:
        break;
    }

    summary.totalStayMinutes += day.totalStayMinutes;
    summary.totalBreakMinutes += day.breakMinutes;
    summary.totalWorkMinutes += day.actualWorkMinutes;
    summary.scheduledInsideMinutes += day.scheduledInsideMinutes;
    summary.statutoryOvertimeMinutes += day.statutoryOvertimeMinutes;
    summary.legalOvertimeMinutes += day.legalOvertimeMinutes;
    summary.nightWorkMinutes += day.nightWorkMinutes;
    summary.holidayWorkMinutes += day.holidayWorkMinutes;

    if (day.lateMinutes > 0) {
      summary.lateCount += 1;
      summary.lateMinutes += day.lateMinutes;
    }
    if (day.earlyLeaveMinutes > 0) {
      summary.earlyLeaveCount += 1;
      summary.earlyLeaveMinutes += day.earlyLeaveMinutes;
    }

    if (day.warnings.length > 0) {
      summary.daysWithWarnings.push(day.workDate);
    }
  }

  return summary;
}
