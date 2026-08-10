import { and, desc, eq } from 'drizzle-orm';
import type { AppDatabase } from '@/server/db/client';
import {
  holidays,
  leaveGrants,
  leaveRequests,
  users,
  type LeaveRequest,
} from '@/server/db/schema';
import { can } from '@/server/auth/rbac';
import {
  calculateLeaveBalance,
  expiryOf,
  nextGrantSchedule,
  type LeaveBalance,
} from '@/domain/leave/paidLeave';
import { dayOfWeek, diffDays, eachDateInRange } from '@/domain/shared/time';
import { AppError, assert } from './errors';
import { createId, loadWorkRules, writeAuditLog, type Actor } from './context';
import {
  assertCanViewUser,
  findUserInOrganization,
  setDayType,
} from './attendanceService';

export type LeaveType = LeaveRequest['leaveType'];

/** 有給残数を消費する休暇種別 */
const PAID_LEAVE_TYPES: LeaveType[] = ['paid', 'half_paid'];

export interface GrantParams {
  actor: Actor;
  userId: string;
  grantDate: string;
  days: number;
  note?: string;
}

/** 有給休暇を付与する（管理者のみ） */
export async function grantPaidLeave(
  db: AppDatabase,
  params: GrantParams,
): Promise<void> {
  assert(can(params.actor.role, 'leave:grant'), 'FORBIDDEN', '有給を付与する権限がありません');
  assert(params.days > 0, 'VALIDATION_ERROR', '付与日数は 1 日以上で入力してください');
  findUserInOrganization(db, params.userId, params.actor.organizationId);

  db.insert(leaveGrants)
    .values({
      id: createId(),
      organizationId: params.actor.organizationId,
      userId: params.userId,
      grantDate: params.grantDate,
      expiresOn: expiryOf(params.grantDate),
      daysTimes10: Math.round(params.days * 10),
      note: params.note ?? null,
    })
    .run();

  writeAuditLog(db, {
    organizationId: params.actor.organizationId,
    actorId: params.actor.id,
    action: 'leave.grant',
    targetType: 'user',
    targetId: params.userId,
    detail: { grantDate: params.grantDate, days: params.days },
  });
}

export interface LeaveBalanceView extends LeaveBalance {
  nextGrant: { grantDate: string; days: number } | null;
}

/** 有給残数を取得する */
export async function getLeaveBalance(
  db: AppDatabase,
  params: { actor: Actor; userId: string; asOf: string },
): Promise<LeaveBalanceView> {
  assertCanViewUser(params.actor, params.userId);

  const user = findUserInOrganization(db, params.userId, params.actor.organizationId);

  const grants = db
    .select()
    .from(leaveGrants)
    .where(eq(leaveGrants.userId, params.userId))
    .all();

  const balance = calculateLeaveBalance({
    asOf: params.asOf,
    grants: grants.map((g) => ({
      grantDate: g.grantDate,
      expiresOn: g.expiresOn,
      days: g.daysTimes10 / 10,
    })),
    consumedDays: consumedPaidLeaveDays(db, params.userId),
  });

  let nextGrant: LeaveBalanceView['nextGrant'] = null;
  try {
    const schedule = nextGrantSchedule(user.hireDate, params.asOf);
    nextGrant = { grantDate: schedule.grantDate, days: schedule.days };
  } catch {
    nextGrant = null;
  }

  return { ...balance, nextGrant };
}

/** 承認済みの有給消化日数を集計する */
function consumedPaidLeaveDays(db: AppDatabase, userId: string): number {
  const approved = db
    .select()
    .from(leaveRequests)
    .where(and(eq(leaveRequests.userId, userId), eq(leaveRequests.status, 'approved')))
    .all();

  return approved
    .filter((r) => PAID_LEAVE_TYPES.includes(r.leaveType))
    .reduce((sum, r) => sum + r.daysTimes10 / 10, 0);
}

export interface CreateLeaveParams {
  actor: Actor;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason: string;
}

export interface LeaveRequestResult extends LeaveRequest {
  days: number;
}

/** 休暇申請を作成する */
export async function createLeaveRequest(
  db: AppDatabase,
  params: CreateLeaveParams,
): Promise<LeaveRequestResult> {
  assert(params.reason.trim().length > 0, 'VALIDATION_ERROR', '申請理由を入力してください');
  assert(
    diffDays(params.startDate, params.endDate) >= 0,
    'VALIDATION_ERROR',
    '終了日は開始日以降にしてください',
  );

  const days = countLeaveDays(db, params.actor.organizationId, params);
  assert(days > 0, 'VALIDATION_ERROR', '対象期間に所定労働日が含まれていません');

  if (PAID_LEAVE_TYPES.includes(params.leaveType)) {
    const balance = await getLeaveBalance(db, {
      actor: params.actor,
      userId: params.actor.id,
      asOf: params.startDate,
    });
    const pending = pendingPaidLeaveDays(db, params.actor.id);
    assert(
      balance.remainingDays - pending >= days,
      'INSUFFICIENT_LEAVE_BALANCE',
      `有給残数が不足しています（残 ${balance.remainingDays - pending} 日 / 申請 ${days} 日）`,
    );
  }

  const request: LeaveRequest = {
    id: createId(),
    organizationId: params.actor.organizationId,
    userId: params.actor.id,
    leaveType: params.leaveType,
    startDate: params.startDate,
    endDate: params.endDate,
    daysTimes10: Math.round(days * 10),
    reason: params.reason.trim(),
    status: 'pending',
    approverId: null,
    decidedAt: null,
    decisionComment: null,
    createdAt: new Date().toISOString(),
  };

  db.insert(leaveRequests).values(request).run();

  writeAuditLog(db, {
    organizationId: params.actor.organizationId,
    actorId: params.actor.id,
    action: 'leave.request',
    targetType: 'leave_request',
    targetId: request.id,
    detail: { leaveType: params.leaveType, days },
  });

  return { ...request, days };
}

/** 申請中（未承認）の有給日数 */
function pendingPaidLeaveDays(db: AppDatabase, userId: string): number {
  return db
    .select()
    .from(leaveRequests)
    .where(and(eq(leaveRequests.userId, userId), eq(leaveRequests.status, 'pending')))
    .all()
    .filter((r) => PAID_LEAVE_TYPES.includes(r.leaveType))
    .reduce((sum, r) => sum + r.daysTimes10 / 10, 0);
}

/** 所定労働日のみを数える。半休は 0.5 日。 */
function countLeaveDays(
  db: AppDatabase,
  organizationId: string,
  params: { leaveType: LeaveType; startDate: string; endDate: string },
): number {
  const rules = loadWorkRules(db, organizationId);
  const holidaySet = new Set(
    db
      .select()
      .from(holidays)
      .where(eq(holidays.organizationId, organizationId))
      .all()
      .map((h) => h.date),
  );

  const workdayCount = eachDateInRange(params.startDate, params.endDate).filter(
    (date) => rules.workdays.includes(dayOfWeek(date)) && !holidaySet.has(date),
  ).length;

  return params.leaveType === 'half_paid' ? workdayCount * 0.5 : workdayCount;
}

export interface LeaveRequestView extends LeaveRequest {
  days: number;
  userName: string;
  employeeCode: string;
}

/** 休暇申請を一覧する */
export async function listLeaveRequests(
  db: AppDatabase,
  params: { actor: Actor; status?: LeaveRequest['status'] },
): Promise<LeaveRequestView[]> {
  const isApprover = can(params.actor.role, 'request:approve');

  return db
    .select({ request: leaveRequests, user: users })
    .from(leaveRequests)
    .innerJoin(users, eq(users.id, leaveRequests.userId))
    .where(
      and(
        eq(leaveRequests.organizationId, params.actor.organizationId),
        ...(params.status ? [eq(leaveRequests.status, params.status)] : []),
        ...(isApprover ? [] : [eq(leaveRequests.userId, params.actor.id)]),
      ),
    )
    .orderBy(desc(leaveRequests.createdAt))
    .all()
    .map(({ request, user }) => ({
      ...request,
      days: request.daysTimes10 / 10,
      userName: user.name,
      employeeCode: user.employeeCode,
    }));
}

const DAY_TYPE_BY_LEAVE: Record<LeaveType, 'paid_leave' | 'half_leave' | 'special_leave'> = {
  paid: 'paid_leave',
  half_paid: 'half_leave',
  special: 'special_leave',
  sick: 'special_leave',
  compensatory: 'special_leave',
};

/** 休暇申請を承認し、勤怠に反映する */
export async function approveLeaveRequest(
  db: AppDatabase,
  params: { actor: Actor; requestId: string; comment?: string },
): Promise<LeaveRequest> {
  const request = loadPendingLeaveRequest(db, params);
  const decidedAt = new Date().toISOString();

  db.update(leaveRequests)
    .set({
      status: 'approved',
      approverId: params.actor.id,
      decidedAt,
      decisionComment: params.comment ?? null,
    })
    .where(eq(leaveRequests.id, request.id))
    .run();

  const rules = loadWorkRules(db, request.organizationId);
  const holidaySet = new Set(
    db
      .select()
      .from(holidays)
      .where(eq(holidays.organizationId, request.organizationId))
      .all()
      .map((h) => h.date),
  );

  for (const date of eachDateInRange(request.startDate, request.endDate)) {
    if (!rules.workdays.includes(dayOfWeek(date)) || holidaySet.has(date)) continue;
    setDayType(db, {
      organizationId: request.organizationId,
      userId: request.userId,
      workDate: date,
      dayType: DAY_TYPE_BY_LEAVE[request.leaveType],
      note: `休暇申請 ${request.id} により設定`,
    });
  }

  writeAuditLog(db, {
    organizationId: request.organizationId,
    actorId: params.actor.id,
    action: 'leave.approve',
    targetType: 'leave_request',
    targetId: request.id,
  });

  return { ...request, status: 'approved', approverId: params.actor.id, decidedAt };
}

/** 休暇申請を却下する */
export async function rejectLeaveRequest(
  db: AppDatabase,
  params: { actor: Actor; requestId: string; comment?: string },
): Promise<LeaveRequest> {
  const request = loadPendingLeaveRequest(db, params);
  const decidedAt = new Date().toISOString();

  db.update(leaveRequests)
    .set({
      status: 'rejected',
      approverId: params.actor.id,
      decidedAt,
      decisionComment: params.comment ?? null,
    })
    .where(eq(leaveRequests.id, request.id))
    .run();

  writeAuditLog(db, {
    organizationId: request.organizationId,
    actorId: params.actor.id,
    action: 'leave.reject',
    targetType: 'leave_request',
    targetId: request.id,
  });

  return { ...request, status: 'rejected', approverId: params.actor.id, decidedAt };
}

function loadPendingLeaveRequest(
  db: AppDatabase,
  params: { actor: Actor; requestId: string },
): LeaveRequest {
  assert(can(params.actor.role, 'request:approve'), 'FORBIDDEN', '承認権限がありません');

  const request = db
    .select()
    .from(leaveRequests)
    .where(eq(leaveRequests.id, params.requestId))
    .get();

  if (!request) throw new AppError('NOT_FOUND', '申請が見つかりません');
  assert(
    request.organizationId === params.actor.organizationId,
    'FORBIDDEN',
    '他組織の申請は操作できません',
  );
  assert(
    request.userId !== params.actor.id,
    'SELF_APPROVAL_FORBIDDEN',
    '自分の申請は承認できません',
  );
  assert(request.status === 'pending', 'ALREADY_DECIDED', '既に処理済みの申請です');

  return request;
}
