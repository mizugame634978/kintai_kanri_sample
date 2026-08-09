import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

/** テナント（契約企業） */
export const organizations = sqliteTable('organizations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  code: text('code').notNull().unique(),
  /** IANA タイムゾーン。例: Asia/Tokyo */
  timezone: text('timezone').notNull().default('Asia/Tokyo'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`),
});

/** 就業規則設定（テナント単位） */
export const workSettings = sqliteTable('work_settings', {
  organizationId: text('organization_id')
    .primaryKey()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  /** 所定労働時間（分） */
  scheduledWorkMinutes: integer('scheduled_work_minutes').notNull().default(480),
  /** 所定始業時刻 HH:mm */
  scheduledStartTime: text('scheduled_start_time').notNull().default('09:00'),
  /** 所定終業時刻 HH:mm */
  scheduledEndTime: text('scheduled_end_time').notNull().default('18:00'),
  /** 打刻丸め単位（分）。1 は丸めなし */
  roundingUnitMinutes: integer('rounding_unit_minutes').notNull().default(1),
  /** 法定労働時間（分/日） */
  legalDailyWorkMinutes: integer('legal_daily_work_minutes').notNull().default(480),
  /** 法定労働時間（分/週） */
  legalWeeklyWorkMinutes: integer('legal_weekly_work_minutes').notNull().default(2400),
  /** 36協定 月間残業上限（分） */
  monthlyOvertimeLimitMinutes: integer('monthly_overtime_limit_minutes')
    .notNull()
    .default(2700),
  /** 36協定 年間残業上限（分） */
  yearlyOvertimeLimitMinutes: integer('yearly_overtime_limit_minutes')
    .notNull()
    .default(21600),
  /** 深夜時間帯 開始 HH:mm */
  nightStartTime: text('night_start_time').notNull().default('22:00'),
  /** 深夜時間帯 終了 HH:mm */
  nightEndTime: text('night_end_time').notNull().default('05:00'),
  /** 所定休憩ルール JSON: [{ "overMinutes": 360, "breakMinutes": 45 }, ...] */
  breakRules: text('break_rules')
    .notNull()
    .default('[{"overMinutes":360,"breakMinutes":45},{"overMinutes":480,"breakMinutes":60}]'),
  /** 週の所定労働日 0=日 ... 6=土 の JSON 配列 */
  workdays: text('workdays').notNull().default('[1,2,3,4,5]'),
});

export const departments = sqliteTable(
  'departments',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    code: text('code').notNull(),
  },
  (t) => [uniqueIndex('departments_org_code_uq').on(t.organizationId, t.code)],
);

/** 役割: admin=人事/システム管理, manager=承認者, member=一般従業員 */
export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    employeeCode: text('employee_code').notNull(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role', { enum: ['admin', 'manager', 'member'] })
      .notNull()
      .default('member'),
    departmentId: text('department_id').references(() => departments.id, {
      onDelete: 'set null',
    }),
    managerId: text('manager_id'),
    hireDate: text('hire_date').notNull(),
    status: text('status', { enum: ['active', 'inactive'] })
      .notNull()
      .default('active'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [
    uniqueIndex('users_email_uq').on(t.email),
    uniqueIndex('users_org_employee_code_uq').on(t.organizationId, t.employeeCode),
    index('users_org_idx').on(t.organizationId),
  ],
);

/** 打刻イベント */
export const timeRecords = sqliteTable(
  'time_records',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** 勤務日 YYYY-MM-DD */
    workDate: text('work_date').notNull(),
    type: text('type', {
      enum: ['clock_in', 'clock_out', 'break_start', 'break_end'],
    }).notNull(),
    /** 打刻時刻 ISO8601（ローカル表現 YYYY-MM-DDTHH:mm:ss） */
    recordedAt: text('recorded_at').notNull(),
    source: text('source', { enum: ['web', 'mobile', 'correction', 'import'] })
      .notNull()
      .default('web'),
    note: text('note'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [
    index('time_records_user_date_idx').on(t.userId, t.workDate),
    index('time_records_org_date_idx').on(t.organizationId, t.workDate),
  ],
);

/** 日次勤怠（勤務区分と確定状態を保持。労働時間は打刻から算出） */
export const attendanceDays = sqliteTable(
  'attendance_days',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    workDate: text('work_date').notNull(),
    dayType: text('day_type', {
      enum: ['workday', 'holiday', 'paid_leave', 'half_leave', 'special_leave', 'absence'],
    })
      .notNull()
      .default('workday'),
    status: text('status', { enum: ['open', 'submitted', 'approved'] })
      .notNull()
      .default('open'),
    note: text('note'),
  },
  (t) => [uniqueIndex('attendance_days_user_date_uq').on(t.userId, t.workDate)],
);

/** 会社休日・祝日 */
export const holidays = sqliteTable(
  'holidays',
  {
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    name: text('name').notNull(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.date] })],
);

/** 打刻修正申請 */
export const correctionRequests = sqliteTable(
  'correction_requests',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    workDate: text('work_date').notNull(),
    requestedClockIn: text('requested_clock_in'),
    requestedClockOut: text('requested_clock_out'),
    requestedBreakMinutes: integer('requested_break_minutes'),
    reason: text('reason').notNull(),
    status: text('status', { enum: ['pending', 'approved', 'rejected', 'cancelled'] })
      .notNull()
      .default('pending'),
    approverId: text('approver_id').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: text('decided_at'),
    decisionComment: text('decision_comment'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [
    index('correction_requests_org_status_idx').on(t.organizationId, t.status),
    index('correction_requests_user_idx').on(t.userId),
  ],
);

/** 休暇申請 */
export const leaveRequests = sqliteTable(
  'leave_requests',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    leaveType: text('leave_type', {
      enum: ['paid', 'half_paid', 'special', 'sick', 'compensatory'],
    }).notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    /** 取得日数（0.5 単位）を 10 倍した整数で保持 */
    daysTimes10: integer('days_times10').notNull(),
    reason: text('reason').notNull(),
    status: text('status', { enum: ['pending', 'approved', 'rejected', 'cancelled'] })
      .notNull()
      .default('pending'),
    approverId: text('approver_id').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: text('decided_at'),
    decisionComment: text('decision_comment'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [
    index('leave_requests_org_status_idx').on(t.organizationId, t.status),
    index('leave_requests_user_idx').on(t.userId),
  ],
);

/** 有給休暇付与履歴 */
export const leaveGrants = sqliteTable(
  'leave_grants',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    grantDate: text('grant_date').notNull(),
    expiresOn: text('expires_on').notNull(),
    daysTimes10: integer('days_times10').notNull(),
    note: text('note'),
  },
  (t) => [index('leave_grants_user_idx').on(t.userId)],
);

/** 監査ログ */
export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id').notNull(),
    actorId: text('actor_id'),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id'),
    detail: text('detail'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [index('audit_logs_org_idx').on(t.organizationId, t.createdAt)],
);

export type Organization = typeof organizations.$inferSelect;
export type WorkSettingsRow = typeof workSettings.$inferSelect;
export type Department = typeof departments.$inferSelect;
export type User = typeof users.$inferSelect;
export type TimeRecord = typeof timeRecords.$inferSelect;
export type AttendanceDay = typeof attendanceDays.$inferSelect;
export type Holiday = typeof holidays.$inferSelect;
export type CorrectionRequest = typeof correctionRequests.$inferSelect;
export type LeaveRequest = typeof leaveRequests.$inferSelect;
export type LeaveGrant = typeof leaveGrants.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
