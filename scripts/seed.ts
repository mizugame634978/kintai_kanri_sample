/**
 * デモ用のシードデータを投入する。
 *   npm run db:seed
 */
import fs from 'node:fs';
import { and, eq } from 'drizzle-orm';
import path from 'node:path';
import { createDatabase } from '../src/server/db/client';
import {
  attendanceDays,
  auditLogs,
  correctionRequests,
  departments,
  holidays,
  leaveGrants,
  leaveRequests,
  organizations,
  timeRecords,
  users,
  workSettings,
} from '../src/server/db/schema';
import { hashPasswordSync } from '../src/server/auth/password';
import { expiryOf } from '../src/domain/leave/paidLeave';
import { addDays, dayOfWeek, eachDateInRange } from '../src/domain/shared/time';

const DB_PATH = process.env.DATABASE_URL ?? path.join(process.cwd(), 'data', 'kintai.db');
/** 決定的なデータを作るための基準日 */
const TODAY = process.env.SEED_TODAY ?? new Date().toISOString().slice(0, 10);

/** 決定的な擬似乱数（seed 固定） */
function createRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return state / 4_294_967_296;
  };
}

const random = createRandom(20260809);

const ORG_ID = 'org-sampleworks';

const DEPARTMENTS = [
  { id: 'dept-exec', code: 'D100', name: '経営管理本部' },
  { id: 'dept-dev', code: 'D200', name: 'プロダクト開発部' },
  { id: 'dept-sales', code: 'D300', name: '営業本部' },
  { id: 'dept-cs', code: 'D400', name: 'カスタマーサクセス部' },
];

interface SeedUser {
  id: string;
  employeeCode: string;
  name: string;
  email: string;
  role: 'admin' | 'manager' | 'member';
  departmentId: string;
  managerId: string | null;
  hireDate: string;
  /** 勤務パターン: 標準 / 残業多め / 夜勤あり */
  pattern: 'standard' | 'overtime' | 'night' | 'light';
}

const USERS: SeedUser[] = [
  { id: 'u-admin', employeeCode: 'E0001', name: '山田 太郎', email: 'admin@sampleworks.co.jp', role: 'admin', departmentId: 'dept-exec', managerId: null, hireDate: '2016-04-01', pattern: 'standard' },
  { id: 'u-mgr-dev', employeeCode: 'E0002', name: '佐藤 花子', email: 'manager@sampleworks.co.jp', role: 'manager', departmentId: 'dept-dev', managerId: 'u-admin', hireDate: '2018-04-01', pattern: 'standard' },
  { id: 'u-mgr-sales', employeeCode: 'E0003', name: '鈴木 健一', email: 'sales.manager@sampleworks.co.jp', role: 'manager', departmentId: 'dept-sales', managerId: 'u-admin', hireDate: '2017-10-01', pattern: 'overtime' },
  { id: 'u-dev-1', employeeCode: 'E0101', name: '田中 一郎', email: 'tanaka@sampleworks.co.jp', role: 'member', departmentId: 'dept-dev', managerId: 'u-mgr-dev', hireDate: '2021-04-01', pattern: 'standard' },
  { id: 'u-dev-2', employeeCode: 'E0102', name: '高橋 美咲', email: 'takahashi@sampleworks.co.jp', role: 'member', departmentId: 'dept-dev', managerId: 'u-mgr-dev', hireDate: '2022-04-01', pattern: 'overtime' },
  { id: 'u-dev-3', employeeCode: 'E0103', name: '伊藤 拓也', email: 'ito@sampleworks.co.jp', role: 'member', departmentId: 'dept-dev', managerId: 'u-mgr-dev', hireDate: '2024-04-01', pattern: 'standard' },
  { id: 'u-dev-4', employeeCode: 'E0104', name: '渡辺 さくら', email: 'watanabe@sampleworks.co.jp', role: 'member', departmentId: 'dept-dev', managerId: 'u-mgr-dev', hireDate: '2025-10-01', pattern: 'light' },
  { id: 'u-sales-1', employeeCode: 'E0201', name: '中村 大輔', email: 'nakamura@sampleworks.co.jp', role: 'member', departmentId: 'dept-sales', managerId: 'u-mgr-sales', hireDate: '2020-04-01', pattern: 'overtime' },
  { id: 'u-sales-2', employeeCode: 'E0202', name: '小林 由紀', email: 'kobayashi@sampleworks.co.jp', role: 'member', departmentId: 'dept-sales', managerId: 'u-mgr-sales', hireDate: '2023-04-01', pattern: 'standard' },
  { id: 'u-cs-1', employeeCode: 'E0301', name: '加藤 涼子', email: 'kato@sampleworks.co.jp', role: 'member', departmentId: 'dept-cs', managerId: 'u-mgr-dev', hireDate: '2019-04-01', pattern: 'night' },
  { id: 'u-cs-2', employeeCode: 'E0302', name: '吉田 翔', email: 'yoshida@sampleworks.co.jp', role: 'member', departmentId: 'dept-cs', managerId: 'u-mgr-dev', hireDate: '2022-10-01', pattern: 'night' },
  { id: 'u-cs-3', employeeCode: 'E0303', name: '山本 千尋', email: 'yamamoto@sampleworks.co.jp', role: 'member', departmentId: 'dept-cs', managerId: 'u-mgr-dev', hireDate: '2024-10-01', pattern: 'standard' },
];

/** 2026 年の主な祝日 */
const HOLIDAYS: Array<[string, string]> = [
  ['2026-06-01', '創立記念日'],
  ['2026-07-20', '海の日'],
  ['2026-08-11', '山の日'],
  ['2026-09-21', '敬老の日'],
  ['2026-09-22', '国民の休日'],
  ['2026-09-23', '秋分の日'],
];

function main(): void {
  if (fs.existsSync(DB_PATH)) {
    fs.rmSync(DB_PATH, { force: true });
    for (const suffix of ['-wal', '-shm']) {
      fs.rmSync(`${DB_PATH}${suffix}`, { force: true });
    }
  }

  const db = createDatabase(DB_PATH);

  // 冪等性のため、既存データを全消去してから投入する
  db.delete(auditLogs).run();
  db.delete(correctionRequests).run();
  db.delete(leaveRequests).run();
  db.delete(leaveGrants).run();
  db.delete(attendanceDays).run();
  db.delete(timeRecords).run();
  db.delete(holidays).run();
  db.delete(users).run();
  db.delete(departments).run();
  db.delete(workSettings).run();
  db.delete(organizations).run();

  db.insert(organizations)
    .values({
      id: ORG_ID,
      name: '株式会社サンプルワークス',
      code: 'SAMPLEWORKS',
      timezone: 'Asia/Tokyo',
    })
    .run();

  db.insert(workSettings).values({ organizationId: ORG_ID }).run();

  db.insert(departments)
    .values(DEPARTMENTS.map((d) => ({ ...d, organizationId: ORG_ID })))
    .run();

  const passwordHash = hashPasswordSync('Password123!');
  db.insert(users)
    .values(
      USERS.map((u) => ({
        id: u.id,
        organizationId: ORG_ID,
        employeeCode: u.employeeCode,
        name: u.name,
        email: u.email,
        passwordHash,
        role: u.role,
        departmentId: u.departmentId,
        managerId: u.managerId,
        hireDate: u.hireDate,
        status: 'active' as const,
      })),
    )
    .run();

  db.insert(holidays)
    .values(HOLIDAYS.map(([date, name]) => ({ organizationId: ORG_ID, date, name })))
    .run();

  const holidaySet = new Set(HOLIDAYS.map(([date]) => date));

  // 有給付与
  db.insert(leaveGrants)
    .values(
      USERS.map((u, index) => {
        const grantDate = '2026-04-01';
        return {
          id: `grant-${u.id}`,
          organizationId: ORG_ID,
          userId: u.id,
          grantDate,
          expiresOn: expiryOf(grantDate),
          daysTimes10: (index % 3 === 0 ? 20 : index % 3 === 1 ? 16 : 14) * 10,
          note: '定期付与',
        };
      }),
    )
    .run();

  // 打刻データ（約 3 ヶ月分）。当日は「未打刻」の状態にしておく。
  const from = addDays(TODAY, -70);
  const lastRecordedDate = addDays(TODAY, -1);
  const records: Array<typeof timeRecords.$inferInsert> = [];
  let recordSeq = 0;

  for (const user of USERS) {
    for (const date of eachDateInRange(from, lastRecordedDate)) {
      const dow = dayOfWeek(date);
      const isHoliday = dow === 0 || dow === 6 || holidaySet.has(date);

      // 休日出勤はごくまれ
      if (isHoliday && random() > 0.06) continue;
      // 平日の欠勤・有給はあとで別途設定するのでここでは軽く間引く
      if (!isHoliday && random() < 0.03) continue;

      const shift = buildShift(user.pattern, isHoliday, random);
      const push = (type: 'clock_in' | 'clock_out' | 'break_start' | 'break_end', time: string, dayShift = 0) => {
        recordSeq += 1;
        records.push({
          id: `tr-${recordSeq}`,
          organizationId: ORG_ID,
          userId: user.id,
          workDate: date,
          type,
          recordedAt: `${dayShift === 0 ? date : addDays(date, dayShift)}T${time}:00`,
          source: 'web',
          createdAt: `${date}T${time}:00`,
        });
      };

      push('clock_in', shift.in);
      push('break_start', shift.breakStart, shift.breakStartDayShift);
      push('break_end', shift.breakEnd, shift.breakEndDayShift);
      push('clock_out', shift.out, shift.outDayShift);
    }
  }

  for (let i = 0; i < records.length; i += 400) {
    db.insert(timeRecords).values(records.slice(i, i + 400)).run();
  }

  // 実行日に依存しないよう、休暇・申請の日付は当日を起点に営業日へスナップする
  const workday = (offsetDays: number, direction: 1 | -1 = 1): string => {
    let date = addDays(TODAY, offsetDays);
    while (dayOfWeek(date) === 0 || dayOfWeek(date) === 6 || holidaySet.has(date)) {
      date = addDays(date, direction);
    }
    return date;
  };

  // 承認済みの有給取得
  const approvedLeaves = [
    { user: 'u-dev-1', start: workday(-34, -1), end: workday(-33) },
    { user: 'u-dev-3', start: workday(-55, -1), end: workday(-55, -1) },
    { user: 'u-sales-2', start: workday(-19, -1), end: workday(-18) },
    { user: 'u-cs-3', start: workday(-6, -1), end: workday(-6, -1) },
  ];

  approvedLeaves.forEach((leave, index) => {
    const days = eachDateInRange(leave.start, leave.end).filter(
      (d) => dayOfWeek(d) !== 0 && dayOfWeek(d) !== 6 && !holidaySet.has(d),
    );
    db.insert(leaveRequests)
      .values({
        id: `leave-approved-${index}`,
        organizationId: ORG_ID,
        userId: leave.user,
        leaveType: 'paid',
        startDate: leave.start,
        endDate: leave.end,
        daysTimes10: days.length * 10,
        reason: '私用のため',
        status: 'approved',
        approverId: 'u-mgr-dev',
        decidedAt: `${addDays(leave.start, -5)}T10:00:00`,
        decisionComment: '承認します',
        createdAt: `${addDays(leave.start, -7)}T09:30:00`,
      })
      .run();

    for (const date of days) {
      db.insert(attendanceDays)
        .values({
          id: `ad-${index}-${date}`,
          organizationId: ORG_ID,
          userId: leave.user,
          workDate: date,
          dayType: 'paid_leave',
          status: 'approved',
          note: '有給休暇',
        })
        .run();
    }

    // 有給取得日の打刻は削除する
    for (const date of eachDateInRange(leave.start, leave.end)) {
      db.delete(timeRecords)
        .where(and(eq(timeRecords.userId, leave.user), eq(timeRecords.workDate, date)))
        .run();
    }
  });

  // 申請中の休暇申請
  const pendingLeaves = [
    { id: 'leave-pending-1', user: 'u-dev-2', start: workday(8), end: workday(9), type: 'paid' as const, reason: '家族旅行のため' },
    { id: 'leave-pending-2', user: 'u-sales-1', start: workday(11), end: workday(11), type: 'half_paid' as const, reason: '通院のため（午後）' },
    { id: 'leave-pending-3', user: 'u-cs-1', start: workday(15), end: workday(17), type: 'paid' as const, reason: 'リフレッシュ休暇' },
  ];

  for (const leave of pendingLeaves) {
    const workdays = eachDateInRange(leave.start, leave.end).filter(
      (d) => dayOfWeek(d) !== 0 && dayOfWeek(d) !== 6 && !holidaySet.has(d),
    ).length;
    db.insert(leaveRequests)
      .values({
        id: leave.id,
        organizationId: ORG_ID,
        userId: leave.user,
        leaveType: leave.type,
        startDate: leave.start,
        endDate: leave.end,
        daysTimes10: leave.type === 'half_paid' ? workdays * 5 : workdays * 10,
        reason: leave.reason,
        status: 'pending',
        createdAt: `${addDays(TODAY, -2)}T13:20:00`,
      })
      .run();
  }

  // 申請中の打刻修正申請
  const pendingCorrections = [
    { id: 'corr-pending-1', user: 'u-dev-1', date: workday(-3, -1), in: '09:00', out: '19:30', brk: 60, reason: '退勤打刻を忘れたため（実際は 19:30 退勤）' },
    { id: 'corr-pending-2', user: 'u-cs-2', date: workday(-5, -1), in: '13:00', out: '22:00', brk: 60, reason: '客先直行のため出勤打刻ができませんでした' },
  ];

  for (const c of pendingCorrections) {
    db.insert(correctionRequests)
      .values({
        id: c.id,
        organizationId: ORG_ID,
        userId: c.user,
        workDate: c.date,
        requestedClockIn: c.in,
        requestedClockOut: c.out,
        requestedBreakMinutes: c.brk,
        reason: c.reason,
        status: 'pending',
        createdAt: `${addDays(TODAY, -1)}T09:10:00`,
      })
      .run();
  }

  console.log('シードデータを投入しました:', DB_PATH);
  console.log(`  組織: 株式会社サンプルワークス / 従業員 ${USERS.length} 名`);
  console.log(`  打刻: ${records.length} 件（${from} 〜 ${lastRecordedDate}）`);
  console.log('  ログイン: admin@sampleworks.co.jp / Password123!');
}

interface Shift {
  in: string;
  breakStart: string;
  breakEnd: string;
  out: string;
  breakStartDayShift: number;
  breakEndDayShift: number;
  outDayShift: number;
}

function buildShift(
  pattern: SeedUser['pattern'],
  isHoliday: boolean,
  rand: () => number,
): Shift {
  if (isHoliday) {
    return {
      in: '10:00',
      breakStart: '12:00',
      breakEnd: '13:00',
      out: '16:00',
      breakStartDayShift: 0,
      breakEndDayShift: 0,
      outDayShift: 0,
    };
  }

  if (pattern === 'night') {
    // 遅番シフト: 13:00 -> 22:00 前後
    const startMin = 780 + Math.floor(rand() * 3) * 30;
    const workMin = 480 + Math.floor(rand() * 5) * 30;
    return buildFromMinutes(startMin, workMin, 60);
  }

  const startMin = 525 + Math.floor(rand() * 5) * 5; // 8:45〜9:05
  const extra =
    pattern === 'overtime'
      ? 120 + Math.floor(rand() * 8) * 15
      : pattern === 'light'
        ? Math.floor(rand() * 2) * 15
        : Math.floor(rand() * 6) * 15;

  return buildFromMinutes(startMin, 480 + extra, 60);
}

function buildFromMinutes(startMin: number, workMin: number, breakMin: number): Shift {
  const breakStartMin = startMin + 195;
  const breakEndMin = breakStartMin + breakMin;
  const outMin = startMin + workMin + breakMin;

  return {
    in: fmt(startMin),
    breakStart: fmt(breakStartMin),
    breakEnd: fmt(breakEndMin),
    out: fmt(outMin),
    breakStartDayShift: Math.floor(breakStartMin / 1440),
    breakEndDayShift: Math.floor(breakEndMin / 1440),
    outDayShift: Math.floor(outMin / 1440),
  };
}

function fmt(minutes: number): string {
  const rest = minutes % 1440;
  const h = Math.floor(rest / 60);
  const m = rest % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

main();
