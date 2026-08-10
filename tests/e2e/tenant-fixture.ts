/**
 * シナリオテスト用のテナント払い出し。
 *
 * シナリオごとに専用の法人（organization）を作り、その中に従業員・打刻・有給を用意する。
 * 他のテストが使う法人とはデータが完全に分離されるため、実行順序に依存しない。
 *
 * E2E サーバーと同じ SQLite ファイルを直接開いて書き込む。
 * WAL モードのため、サーバー側の接続と同時に読み書きできる。
 */
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../src/server/db/schema';
import { hashPasswordSync } from '../../src/server/auth/password';
import { expiryOf } from '../../src/domain/leave/paidLeave';
import { addDays, dayOfWeek } from '../../src/domain/shared/time';

export const TENANT_PASSWORD = 'Password123!';

const DB_PATH = process.env.DATABASE_URL ?? path.join(process.cwd(), 'data', 'e2e.db');

/** パスワードハッシュは高コストなので全テナントで使い回す */
const PASSWORD_HASH = hashPasswordSync(TENANT_PASSWORD);

function openDb() {
  const sqlite = new Database(DB_PATH);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  return { db: drizzle(sqlite, { schema }), sqlite };
}

export interface Account {
  id: string;
  email: string;
  name: string;
  employeeCode: string;
}

export interface Tenant {
  organizationId: string;
  code: string;
  name: string;
  admin: Account;
  manager: Account;
  /** members[0] が主役の従業員 */
  members: Account[];
}

export interface WorkSettingsOverride {
  scheduledStartTime?: string;
  scheduledEndTime?: string;
  scheduledWorkMinutes?: number;
  roundingUnitMinutes?: number;
}

export interface CreateTenantOptions {
  /** シナリオ識別子。法人コードとメールアドレスの一意化に使う */
  key: string;
  /** 一般社員の人数（既定 1） */
  memberCount?: number;
  workSettings?: WorkSettingsOverride;
  holidays?: Array<{ date: string; name: string }>;
}

/** シナリオ専用の法人と従業員を作成する */
export function createTenant(options: CreateTenantOptions): Tenant {
  const { db, sqlite } = openDb();
  try {
    const suffix = randomUUID().slice(0, 8);
    const organizationId = `org-${options.key}-${suffix}`;
    const code = `${options.key.toUpperCase().replace(/[^A-Z0-9]/g, '')}${suffix.toUpperCase()}`;
    const name = `テスト法人 ${options.key}`;

    db.insert(schema.organizations).values({ id: organizationId, name, code }).run();
    db.insert(schema.workSettings)
      .values({ organizationId, ...options.workSettings })
      .run();

    const departmentId = `dept-${suffix}`;
    db.insert(schema.departments)
      .values({ id: departmentId, organizationId, name: '検証部', code: 'T100' })
      .run();

    const makeAccount = (
      role: 'admin' | 'manager' | 'member',
      index: number,
    ): Account & { role: typeof role } => ({
      id: `user-${suffix}-${role}-${index}`,
      email: `${role}${index}.${suffix}@${options.key}.test`,
      name:
        role === 'admin'
          ? `管理 ${suffix.slice(0, 4)}`
          : role === 'manager'
            ? `承認 ${suffix.slice(0, 4)}`
            : `社員${index} ${suffix.slice(0, 4)}`,
      employeeCode: `${role[0]?.toUpperCase()}${index}${suffix.slice(0, 4).toUpperCase()}`,
      role,
    });

    const admin = makeAccount('admin', 0);
    const manager = makeAccount('manager', 0);
    const members = Array.from({ length: options.memberCount ?? 1 }, (_, i) =>
      makeAccount('member', i + 1),
    );

    db.insert(schema.users)
      .values(
        [admin, manager, ...members].map((account) => ({
          id: account.id,
          organizationId,
          employeeCode: account.employeeCode,
          name: account.name,
          email: account.email,
          passwordHash: PASSWORD_HASH,
          role: account.role,
          departmentId,
          managerId: account.role === 'member' ? manager.id : null,
          hireDate: '2020-04-01',
          status: 'active' as const,
        })),
      )
      .run();

    if (options.holidays?.length) {
      db.insert(schema.holidays)
        .values(options.holidays.map((h) => ({ organizationId, ...h })))
        .run();
    }

    return {
      organizationId,
      code,
      name,
      admin: strip(admin),
      manager: strip(manager),
      members: members.map(strip),
    };
  } finally {
    sqlite.close();
  }
}

function strip(account: Account & { role: string }): Account {
  return {
    id: account.id,
    email: account.email,
    name: account.name,
    employeeCode: account.employeeCode,
  };
}

export interface PunchDay {
  date: string;
  clockIn: string;
  clockOut: string;
  /** 休憩時間（分）。既定 60 */
  breakMinutes?: number;
  /** 退勤が翌日になる場合に 1 を指定する */
  clockOutDayShift?: number;
}

/** 指定従業員に打刻データを直接投入する */
export function seedPunches(
  tenant: Tenant,
  userId: string,
  days: PunchDay[],
): void {
  const { db, sqlite } = openDb();
  try {
    const rows: Array<typeof schema.timeRecords.$inferInsert> = [];

    for (const day of days) {
      const breakMinutes = day.breakMinutes ?? 60;
      const push = (
        type: 'clock_in' | 'clock_out' | 'break_start' | 'break_end',
        at: string,
      ) => {
        rows.push({
          id: randomUUID(),
          organizationId: tenant.organizationId,
          userId,
          workDate: day.date,
          type,
          recordedAt: at,
          source: 'web',
          createdAt: `${day.date}T00:00:00`,
        });
      };

      push('clock_in', `${day.date}T${day.clockIn}:00`);

      if (breakMinutes > 0) {
        // 休憩は出勤の 3 時間後から。合計時間のみが計算に影響する
        const start = shiftTime(day.date, day.clockIn, 180);
        push('break_start', start.iso);
        push('break_end', shiftTime(start.date, start.time, breakMinutes).iso);
      }

      const outDate =
        day.clockOutDayShift && day.clockOutDayShift > 0
          ? addDays(day.date, day.clockOutDayShift)
          : day.date;
      push('clock_out', `${outDate}T${day.clockOut}:00`);
    }

    if (rows.length > 0) {
      db.insert(schema.timeRecords).values(rows).run();
    }
  } finally {
    sqlite.close();
  }
}

function shiftTime(
  date: string,
  time: string,
  addMinutes: number,
): { date: string; time: string; iso: string } {
  const [h = '0', m = '0'] = time.split(':');
  const total = Number(h) * 60 + Number(m) + addMinutes;
  const dayShift = Math.floor(total / 1440);
  const rest = total - dayShift * 1440;
  const nextDate = dayShift === 0 ? date : addDays(date, dayShift);
  const nextTime = `${String(Math.floor(rest / 60)).padStart(2, '0')}:${String(rest % 60).padStart(2, '0')}`;
  return { date: nextDate, time: nextTime, iso: `${nextDate}T${nextTime}:00` };
}

/** 有給を付与する */
export function seedLeaveGrant(
  tenant: Tenant,
  userId: string,
  params: { grantDate: string; days: number },
): void {
  const { db, sqlite } = openDb();
  try {
    db.insert(schema.leaveGrants)
      .values({
        id: randomUUID(),
        organizationId: tenant.organizationId,
        userId,
        grantDate: params.grantDate,
        expiresOn: expiryOf(params.grantDate),
        daysTimes10: Math.round(params.days * 10),
        note: 'シナリオテスト用の付与',
      })
      .run();
  } finally {
    sqlite.close();
  }
}

/** 指定した日から遡って、所定労働日（平日）を count 日ぶん集める */
export function recentWorkdays(from: string, count: number): string[] {
  const dates: string[] = [];
  let cursor = from;
  while (dates.length < count) {
    if (dayOfWeek(cursor) !== 0 && dayOfWeek(cursor) !== 6) dates.push(cursor);
    cursor = addDays(cursor, -1);
  }
  return dates.reverse();
}

/** 指定した日から先の、最初の所定労働日（平日）を返す */
export function nextWorkday(from: string, offset = 0): string {
  let cursor = addDays(from, offset);
  while (dayOfWeek(cursor) === 0 || dayOfWeek(cursor) === 6) {
    cursor = addDays(cursor, 1);
  }
  return cursor;
}

export { addDays };
