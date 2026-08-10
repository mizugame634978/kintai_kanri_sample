import { and, asc, between, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@/server/db/client';
import {
  attendanceDays,
  holidays,
  timeRecords,
  users,
  type TimeRecord,
} from '@/server/db/schema';
import { can } from '@/server/auth/rbac';
import { calculateDailyAttendance } from '@/domain/attendance/calculator';
import { summarizeMonth, type MonthlySummary } from '@/domain/attendance/monthlySummary';
import type {
  BreakInput,
  DailyAttendanceResult,
  DayType,
  WorkRules,
} from '@/domain/attendance/types';
import {
  DEFAULT_OVERTIME_LIMITS,
  evaluateOvertimeCompliance,
  projectMonthlyOvertime,
  type OvertimeComplianceResult,
} from '@/domain/overtime/agreement36';
import {
  addDays,
  dateOf,
  dayOfWeek,
  eachDateInRange,
  monthRange,
  shiftMonth,
} from '@/domain/shared/time';
import { AppError, assert } from './errors';
import { createId, loadWorkRules, writeAuditLog, type Actor } from './context';

export type PunchType = 'clock_in' | 'clock_out' | 'break_start' | 'break_end';

export interface PunchParams {
  actor: Actor;
  type: PunchType;
  at: string;
  source?: 'web' | 'mobile';
  note?: string;
  /** 管理者が代理で打刻する対象ユーザー */
  userId?: string;
}

export interface PunchResult {
  record: TimeRecord;
  workDate: string;
  state: DailyAttendanceResult['state'];
}

const PUNCH_LABELS: Record<PunchType, string> = {
  clock_in: '出勤',
  clock_out: '退勤',
  break_start: '休憩開始',
  break_end: '休憩終了',
};

/** 打刻を記録する。打刻順序の整合性を検証してから登録する。 */
export async function punch(db: AppDatabase, params: PunchParams): Promise<PunchResult> {
  const targetUserId = params.userId ?? params.actor.id;
  assert(
    targetUserId === params.actor.id || can(params.actor.role, 'attendance:view_all'),
    'FORBIDDEN',
    '他の従業員の打刻を行う権限がありません',
  );
  // 代理打刻でも、対象が同一テナントの従業員であることを確認する
  findUserInOrganization(db, targetUserId, params.actor.organizationId);

  const workDate = resolveWorkDate(db, targetUserId, params.type, params.at);
  const dayRecords = loadDayRecords(db, targetUserId, workDate);

  validatePunchOrder(params.type, dayRecords);

  const record: TimeRecord = {
    id: createId(),
    organizationId: params.actor.organizationId,
    userId: targetUserId,
    workDate,
    type: params.type,
    recordedAt: params.at,
    source: params.source ?? 'web',
    note: params.note ?? null,
    createdAt: new Date().toISOString(),
  };

  db.insert(timeRecords).values(record).run();

  writeAuditLog(db, {
    organizationId: params.actor.organizationId,
    actorId: params.actor.id,
    action: 'attendance.punch',
    targetType: 'time_record',
    targetId: record.id,
    detail: { type: params.type, workDate, at: params.at, userId: targetUserId },
  });

  const rules = loadWorkRules(db, params.actor.organizationId);
  const attendance = buildDailyAttendance(
    workDate,
    [...dayRecords, record],
    resolveDayType(db, params.actor.organizationId, targetUserId, workDate, rules),
    rules,
  );

  return { record, workDate, state: attendance.state };
}

/** 打刻の種別に応じて、どの勤務日に属する打刻かを決定する（日跨ぎ勤務対応）。 */
function resolveWorkDate(
  db: AppDatabase,
  userId: string,
  type: PunchType,
  at: string,
): string {
  const today = dateOf(at);
  if (type === 'clock_in') return today;

  const yesterday = addDays(today, -1);
  for (const candidate of [today, yesterday]) {
    const records = loadDayRecords(db, userId, candidate);
    const hasClockIn = records.some((r) => r.type === 'clock_in');
    const hasClockOut = records.some((r) => r.type === 'clock_out');
    if (hasClockIn && !hasClockOut) return candidate;
  }
  return today;
}

function loadDayRecords(
  db: AppDatabase,
  userId: string,
  workDate: string,
): TimeRecord[] {
  return db
    .select()
    .from(timeRecords)
    .where(and(eq(timeRecords.userId, userId), eq(timeRecords.workDate, workDate)))
    .orderBy(asc(timeRecords.recordedAt), asc(timeRecords.createdAt))
    .all();
}

function validatePunchOrder(type: PunchType, records: TimeRecord[]): void {
  const hasClockIn = records.some((r) => r.type === 'clock_in');
  const hasClockOut = records.some((r) => r.type === 'clock_out');
  const onBreak = isOnBreak(records);

  switch (type) {
    case 'clock_in':
      assert(!hasClockIn, 'ALREADY_CLOCKED_IN', '既に出勤打刻が登録されています');
      break;
    case 'clock_out':
      assert(hasClockIn, 'NOT_CLOCKED_IN', '出勤打刻がありません');
      assert(!hasClockOut, 'ALREADY_CLOCKED_OUT', '既に退勤打刻が登録されています');
      assert(!onBreak, 'BREAK_NOT_ENDED', '休憩中です。休憩終了を打刻してください');
      break;
    case 'break_start':
      assert(hasClockIn, 'NOT_CLOCKED_IN', '出勤打刻がありません');
      assert(!hasClockOut, 'ALREADY_CLOCKED_OUT', '既に退勤しています');
      assert(!onBreak, 'ALREADY_ON_BREAK', '既に休憩中です');
      break;
    case 'break_end':
      assert(onBreak, 'NOT_ON_BREAK', '休憩を開始していません');
      break;
  }
}

function isOnBreak(records: TimeRecord[]): boolean {
  const starts = records.filter((r) => r.type === 'break_start').length;
  const ends = records.filter((r) => r.type === 'break_end').length;
  return starts > ends;
}

/** 打刻列から日次勤怠計算の入力を組み立てて計算する */
export function buildDailyAttendance(
  workDate: string,
  records: TimeRecord[],
  dayType: DayType,
  rules: WorkRules,
): DailyAttendanceResult {
  const sorted = [...records].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));

  const clockIn = sorted.find((r) => r.type === 'clock_in')?.recordedAt ?? null;
  const clockOut =
    [...sorted].reverse().find((r) => r.type === 'clock_out')?.recordedAt ?? null;

  const breaks: BreakInput[] = [];
  for (const record of sorted) {
    if (record.type === 'break_start') {
      breaks.push({ start: record.recordedAt, end: null });
    } else if (record.type === 'break_end') {
      const open = [...breaks].reverse().find((b) => b.end === null);
      if (open) open.end = record.recordedAt;
    }
  }

  return calculateDailyAttendance({ workDate, dayType, clockIn, clockOut, breaks, rules });
}

/** 勤務区分を判定する（休暇 > 会社休日 > 所定休日 > 所定労働日） */
function resolveDayType(
  db: AppDatabase,
  organizationId: string,
  userId: string,
  workDate: string,
  rules: WorkRules,
): DayType {
  const day = db
    .select()
    .from(attendanceDays)
    .where(and(eq(attendanceDays.userId, userId), eq(attendanceDays.workDate, workDate)))
    .get();
  if (day) return day.dayType;

  const holiday = db
    .select()
    .from(holidays)
    .where(and(eq(holidays.organizationId, organizationId), eq(holidays.date, workDate)))
    .get();
  if (holiday) return 'holiday';

  return rules.workdays.includes(dayOfWeek(workDate)) ? 'workday' : 'holiday';
}

export interface DailyDetail {
  attendance: DailyAttendanceResult;
  records: TimeRecord[];
  user: { id: string; name: string; employeeCode: string };
}

export interface DailyDetailParams {
  actor: Actor;
  userId: string;
  workDate: string;
}

/** 指定日の勤怠明細を取得する */
export async function getDailyDetail(
  db: AppDatabase,
  params: DailyDetailParams,
): Promise<DailyDetail> {
  assertCanViewUser(params.actor, params.userId);

  const user = findUserInOrganization(db, params.userId, params.actor.organizationId);

  const rules = loadWorkRules(db, params.actor.organizationId);
  const records = loadDayRecords(db, params.userId, params.workDate);
  const dayType = resolveDayType(
    db,
    params.actor.organizationId,
    params.userId,
    params.workDate,
    rules,
  );

  return {
    attendance: buildDailyAttendance(params.workDate, records, dayType, rules),
    records,
    user: { id: user.id, name: user.name, employeeCode: user.employeeCode },
  };
}

export interface MonthlyAttendance {
  month: string;
  user: { id: string; name: string; employeeCode: string };
  days: DailyAttendanceResult[];
  summary: MonthlySummary;
  compliance: OvertimeComplianceResult;
  projection: { projectedOvertimeMinutes: number };
}

export interface MonthlyParams {
  actor: Actor;
  userId: string;
  month: string;
}

/** 月次の勤怠一覧・サマリ・36 協定判定を取得する */
export async function getMonthlyAttendance(
  db: AppDatabase,
  params: MonthlyParams,
): Promise<MonthlyAttendance> {
  assertCanViewUser(params.actor, params.userId);

  const user = findUserInOrganization(db, params.userId, params.actor.organizationId);

  const rules = loadWorkRules(db, params.actor.organizationId);
  const { start, end } = monthRange(params.month);

  // 36 協定の年間判定のため、年度開始月から当月末までをまとめて計算する
  const fiscalStartMonth = fiscalYearStartMonth(params.month);
  const rangeStart = monthRange(fiscalStartMonth).start;
  const byDate = computeRange(db, params.actor.organizationId, params.userId, rangeStart, end, rules);

  const days = eachDateInRange(start, end).map(
    (date) => byDate.get(date) ?? emptyDay(date, rules, db, params.actor.organizationId, params.userId),
  );
  const summary = summarizeMonth(params.month, days);

  const monthlyTotals = aggregateByMonth(byDate);
  const currentTotals = monthlyTotals.get(params.month) ?? { overtime: 0, holiday: 0 };

  const trailing: number[] = [];
  for (let i = 1; i <= 5; i += 1) {
    const m = shiftMonth(params.month, -i);
    const t = monthlyTotals.get(m);
    if (!t) break;
    trailing.push(t.overtime + t.holiday);
  }

  const yearlyOvertimeMinutes = [...monthlyTotals.values()].reduce(
    (sum, t) => sum + t.overtime,
    0,
  );
  const monthsOver45hInYear = [...monthlyTotals.values()].filter(
    (t) => t.overtime > DEFAULT_OVERTIME_LIMITS.monthlyPrincipleMinutes,
  ).length;

  const compliance = evaluateOvertimeCompliance({
    month: params.month,
    monthlyOvertimeMinutes: currentTotals.overtime,
    monthlyHolidayWorkMinutes: currentTotals.holiday,
    trailingMonthsOvertimeMinutes: trailing,
    yearlyOvertimeMinutes,
    monthsOver45hInYear,
  });

  const scheduledDays = days.filter((d) => d.dayType === 'workday');
  const elapsedWorkingDays = days.filter(
    (d) => d.dayType === 'workday' && d.actualWorkMinutes > 0,
  ).length;

  return {
    month: params.month,
    user: { id: user.id, name: user.name, employeeCode: user.employeeCode },
    days,
    summary,
    compliance,
    projection: projectMonthlyOvertime({
      overtimeMinutesSoFar: summary.legalOvertimeMinutes,
      elapsedWorkingDays,
      totalWorkingDays: scheduledDays.length,
    }),
  };
}

/** 期間内の日次勤怠をまとめて計算する（打刻・勤務区分を一括読み込み） */
export function computeRange(
  db: AppDatabase,
  organizationId: string,
  userId: string,
  from: string,
  to: string,
  rules: WorkRules,
): Map<string, DailyAttendanceResult> {
  const records = db
    .select()
    .from(timeRecords)
    .where(and(eq(timeRecords.userId, userId), between(timeRecords.workDate, from, to)))
    .all();

  const dayRows = db
    .select()
    .from(attendanceDays)
    .where(
      and(eq(attendanceDays.userId, userId), between(attendanceDays.workDate, from, to)),
    )
    .all();

  const holidayRows = db
    .select()
    .from(holidays)
    .where(
      and(eq(holidays.organizationId, organizationId), between(holidays.date, from, to)),
    )
    .all();

  const recordsByDate = new Map<string, TimeRecord[]>();
  for (const record of records) {
    const list = recordsByDate.get(record.workDate) ?? [];
    list.push(record);
    recordsByDate.set(record.workDate, list);
  }

  const dayTypeByDate = new Map<string, DayType>();
  for (const row of dayRows) dayTypeByDate.set(row.workDate, row.dayType);
  const holidaySet = new Set(holidayRows.map((h) => h.date));

  const result = new Map<string, DailyAttendanceResult>();
  for (const date of eachDateInRange(from, to)) {
    const dayType =
      dayTypeByDate.get(date) ??
      (holidaySet.has(date)
        ? 'holiday'
        : rules.workdays.includes(dayOfWeek(date))
          ? 'workday'
          : 'holiday');
    result.set(
      date,
      buildDailyAttendance(date, recordsByDate.get(date) ?? [], dayType, rules),
    );
  }
  return result;
}

function emptyDay(
  date: string,
  rules: WorkRules,
  db: AppDatabase,
  organizationId: string,
  userId: string,
): DailyAttendanceResult {
  return buildDailyAttendance(
    date,
    [],
    resolveDayType(db, organizationId, userId, date, rules),
    rules,
  );
}

function aggregateByMonth(
  byDate: Map<string, DailyAttendanceResult>,
): Map<string, { overtime: number; holiday: number }> {
  const totals = new Map<string, { overtime: number; holiday: number }>();
  for (const [date, day] of byDate) {
    const month = date.slice(0, 7);
    const current = totals.get(month) ?? { overtime: 0, holiday: 0 };
    current.overtime += day.legalOvertimeMinutes;
    current.holiday += day.holidayWorkMinutes;
    totals.set(month, current);
  }
  return totals;
}

/** 年度（4 月始まり）の開始月を返す */
function fiscalYearStartMonth(month: string): string {
  const [yearPart = '2000', monthPart = '01'] = month.split('-');
  const year = Number(yearPart);
  const m = Number(monthPart);
  return m >= 4 ? `${year}-04` : `${year - 1}-04`;
}

/**
 * 従業員を「操作者と同一テナントに属する」条件付きで取得する。
 * 他テナントの ID を渡された場合は存在しないものとして扱い、
 * ID の存在有無が漏れないようにする。
 */
export function findUserInOrganization(
  db: AppDatabase,
  userId: string,
  organizationId: string,
) {
  const user = db
    .select()
    .from(users)
    .where(and(eq(users.id, userId), eq(users.organizationId, organizationId)))
    .get();

  if (!user) throw new AppError('NOT_FOUND', '従業員が見つかりません');
  return user;
}

export function assertCanViewUser(actor: Actor, userId: string): void {
  assert(
    actor.id === userId || can(actor.role, 'attendance:view_all'),
    'FORBIDDEN',
    '他の従業員の勤怠を参照する権限がありません',
  );
}

/** 部下・全社の一覧表示用に、複数従業員の月次サマリを取得する */
export async function getTeamMonthlySummaries(
  db: AppDatabase,
  params: { actor: Actor; month: string; departmentId?: string },
): Promise<
  Array<{
    user: { id: string; name: string; employeeCode: string; departmentId: string | null };
    summary: MonthlySummary;
    compliance: OvertimeComplianceResult;
  }>
> {
  assert(
    can(params.actor.role, 'report:view_all'),
    'FORBIDDEN',
    '全社の勤怠を参照する権限がありません',
  );

  const members = db
    .select()
    .from(users)
    .where(
      and(
        eq(users.organizationId, params.actor.organizationId),
        eq(users.status, 'active'),
        ...(params.departmentId ? [eq(users.departmentId, params.departmentId)] : []),
      ),
    )
    .orderBy(asc(users.employeeCode))
    .all();

  const results = [];
  for (const member of members) {
    const monthly = await getMonthlyAttendance(db, {
      actor: params.actor,
      userId: member.id,
      month: params.month,
    });
    results.push({
      user: {
        id: member.id,
        name: member.name,
        employeeCode: member.employeeCode,
        departmentId: member.departmentId,
      },
      summary: monthly.summary,
      compliance: monthly.compliance,
    });
  }
  return results;
}

/** 打刻を置き換える（修正申請の承認時に使用） */
export function replaceDayRecords(
  db: AppDatabase,
  params: {
    organizationId: string;
    userId: string;
    workDate: string;
    clockIn: string | null;
    clockOut: string | null;
    breakMinutes: number;
  },
): void {
  db.delete(timeRecords)
    .where(
      and(
        eq(timeRecords.userId, params.userId),
        eq(timeRecords.workDate, params.workDate),
      ),
    )
    .run();

  const rows: TimeRecord[] = [];
  const base = {
    organizationId: params.organizationId,
    userId: params.userId,
    workDate: params.workDate,
    source: 'correction' as const,
    note: '修正申請の承認により登録',
    createdAt: new Date().toISOString(),
  };

  if (params.clockIn) {
    rows.push({ ...base, id: createId(), type: 'clock_in', recordedAt: params.clockIn });
  }

  if (params.clockIn && params.breakMinutes > 0) {
    // 休憩は勤務時間の中央に配置する（合計時間のみが計算に影響する）
    const start = addMinutesToIso(params.clockIn, 180);
    rows.push({ ...base, id: createId(), type: 'break_start', recordedAt: start });
    rows.push({
      ...base,
      id: createId(),
      type: 'break_end',
      recordedAt: addMinutesToIso(start, params.breakMinutes),
    });
  }

  if (params.clockOut) {
    rows.push({ ...base, id: createId(), type: 'clock_out', recordedAt: params.clockOut });
  }

  if (rows.length > 0) {
    db.insert(timeRecords).values(rows).run();
  }
}

function addMinutesToIso(iso: string, minutes: number): string {
  const [datePart = '', timePart = '00:00:00'] = iso.split('T');
  const [h = '0', m = '0', s = '00'] = timePart.split(':');
  const total = Number(h) * 60 + Number(m) + minutes;
  const dayShift = Math.floor(total / 1440);
  const rest = total - dayShift * 1440;
  const date = dayShift === 0 ? datePart : addDays(datePart, dayShift);
  const hh = String(Math.floor(rest / 60)).padStart(2, '0');
  const mm = String(rest % 60).padStart(2, '0');
  return `${date}T${hh}:${mm}:${s}`;
}

/** 勤務区分を設定する（休暇承認時など） */
export function setDayType(
  db: AppDatabase,
  params: {
    organizationId: string;
    userId: string;
    workDate: string;
    dayType: DayType;
    note?: string;
  },
): void {
  const existing = db
    .select()
    .from(attendanceDays)
    .where(
      and(
        eq(attendanceDays.userId, params.userId),
        eq(attendanceDays.workDate, params.workDate),
      ),
    )
    .get();

  if (existing) {
    db.update(attendanceDays)
      .set({ dayType: params.dayType, note: params.note ?? existing.note })
      .where(eq(attendanceDays.id, existing.id))
      .run();
    return;
  }

  db.insert(attendanceDays)
    .values({
      id: createId(),
      organizationId: params.organizationId,
      userId: params.userId,
      workDate: params.workDate,
      dayType: params.dayType,
      note: params.note ?? null,
    })
    .run();
}

/** 指定期間の打刻がある日付を返す（CSV 出力などで使用） */
export function listUsersByIds(db: AppDatabase, ids: string[]) {
  if (ids.length === 0) return [];
  return db.select().from(users).where(inArray(users.id, ids)).all();
}
