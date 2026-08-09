/** 勤務区分 */
export type DayType =
  | 'workday'
  | 'holiday'
  | 'paid_leave'
  | 'half_leave'
  | 'special_leave'
  | 'absence';

/** 就業規則（テナント単位の設定を計算用に正規化したもの） */
export interface WorkRules {
  /** 所定労働時間（分） */
  scheduledWorkMinutes: number;
  /** 所定始業時刻 HH:mm */
  scheduledStartTime: string;
  /** 所定終業時刻 HH:mm */
  scheduledEndTime: string;
  /** 打刻丸め単位（分）。1 は丸めなし */
  roundingUnitMinutes: number;
  /** 法定労働時間（分/日） */
  legalDailyWorkMinutes: number;
  /** 法定労働時間（分/週） */
  legalWeeklyWorkMinutes: number;
  /** 深夜時間帯 開始 HH:mm */
  nightStartTime: string;
  /** 深夜時間帯 終了 HH:mm */
  nightEndTime: string;
  /** 法定休憩ルール（労働時間が overMinutes を超えたら breakMinutes 必要） */
  breakRules: Array<{ overMinutes: number; breakMinutes: number }>;
  /** 所定労働日の曜日（0=日曜） */
  workdays: number[];
}

export type AttendanceWarningCode =
  | 'MISSING_CLOCK_IN'
  | 'MISSING_CLOCK_OUT'
  | 'INVALID_RECORD_ORDER'
  | 'BREAK_SHORTAGE'
  | 'LATE_ARRIVAL'
  | 'EARLY_LEAVE'
  | 'LONG_WORK_DAY';

export interface AttendanceWarning {
  code: AttendanceWarningCode;
  message: string;
  severity: 'info' | 'warning' | 'error';
}

export interface BreakInput {
  /** ISO ローカル日時 */
  start: string;
  /** 休憩中は null */
  end: string | null;
}

export interface DailyAttendanceInput {
  workDate: string;
  dayType: DayType;
  clockIn: string | null;
  clockOut: string | null;
  breaks: BreakInput[];
  rules: WorkRules;
}

export type AttendanceState =
  | 'not_started'
  | 'working'
  | 'on_break'
  | 'finished'
  | 'leave'
  | 'absent';

export interface DailyAttendanceResult {
  workDate: string;
  dayType: DayType;
  state: AttendanceState;
  /** 勤務日 00:00 起点の経過分。未打刻は null */
  clockInMinutes: number | null;
  clockOutMinutes: number | null;
  /** 拘束時間（分） */
  totalStayMinutes: number;
  /** 休憩時間（分） */
  breakMinutes: number;
  /** 実労働時間（分） */
  actualWorkMinutes: number;
  /** みなし労働時間（休暇分。集計時に労働時間へ加算する） */
  deemedWorkMinutes: number;
  /** 所定内労働（分） */
  scheduledInsideMinutes: number;
  /** 法定内残業（所定超〜法定労働時間まで） */
  statutoryOvertimeMinutes: number;
  /** 法定外残業（25% 割増対象） */
  legalOvertimeMinutes: number;
  /** 深夜労働（分） */
  nightWorkMinutes: number;
  /** 法定休日労働（分） */
  holidayWorkMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  /** 法定で必要な休憩時間（分） */
  requiredBreakMinutes: number;
  warnings: AttendanceWarning[];
}
