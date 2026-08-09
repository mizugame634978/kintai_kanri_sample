import { and, desc, eq } from 'drizzle-orm';
import type { AppDatabase } from '@/server/db/client';
import { correctionRequests, users, type CorrectionRequest } from '@/server/db/schema';
import { can } from '@/server/auth/rbac';
import { parseHHmm } from '@/domain/shared/time';
import { AppError, assert } from './errors';
import { createId, writeAuditLog, type Actor } from './context';
import { replaceDayRecords } from './attendanceService';

export interface CreateCorrectionParams {
  actor: Actor;
  workDate: string;
  requestedClockIn: string | null;
  requestedClockOut: string | null;
  requestedBreakMinutes: number;
  reason: string;
}

/** 打刻修正申請を作成する */
export async function createCorrectionRequest(
  db: AppDatabase,
  params: CreateCorrectionParams,
): Promise<CorrectionRequest> {
  assert(params.reason.trim().length > 0, 'VALIDATION_ERROR', '申請理由を入力してください');
  assert(
    /^\d{4}-\d{2}-\d{2}$/.test(params.workDate),
    'VALIDATION_ERROR',
    '対象日の形式が不正です',
  );

  if (params.requestedClockIn && params.requestedClockOut) {
    const start = parseHHmm(params.requestedClockIn);
    const end = parseHHmm(params.requestedClockOut);
    assert(end > start, 'VALIDATION_ERROR', '退勤時刻は出勤時刻より後にしてください');
    assert(
      params.requestedBreakMinutes <= end - start,
      'VALIDATION_ERROR',
      '休憩時間が勤務時間を超えています',
    );
  }

  assert(
    params.requestedBreakMinutes >= 0,
    'VALIDATION_ERROR',
    '休憩時間は 0 分以上で入力してください',
  );

  const request: CorrectionRequest = {
    id: createId(),
    organizationId: params.actor.organizationId,
    userId: params.actor.id,
    workDate: params.workDate,
    requestedClockIn: params.requestedClockIn,
    requestedClockOut: params.requestedClockOut,
    requestedBreakMinutes: params.requestedBreakMinutes,
    reason: params.reason.trim(),
    status: 'pending',
    approverId: null,
    decidedAt: null,
    decisionComment: null,
    createdAt: new Date().toISOString(),
  };

  db.insert(correctionRequests).values(request).run();

  writeAuditLog(db, {
    organizationId: params.actor.organizationId,
    actorId: params.actor.id,
    action: 'correction.create',
    targetType: 'correction_request',
    targetId: request.id,
    detail: { workDate: params.workDate },
  });

  return request;
}

export interface CorrectionRequestView extends CorrectionRequest {
  userName: string;
  employeeCode: string;
  approverName: string | null;
}

/** 修正申請を一覧する。承認権限がなければ自分の申請のみ返す。 */
export async function listCorrectionRequests(
  db: AppDatabase,
  params: { actor: Actor; status?: CorrectionRequest['status'] },
): Promise<CorrectionRequestView[]> {
  const isApprover = can(params.actor.role, 'request:approve');

  const rows = db
    .select({ request: correctionRequests, user: users })
    .from(correctionRequests)
    .innerJoin(users, eq(users.id, correctionRequests.userId))
    .where(
      and(
        eq(correctionRequests.organizationId, params.actor.organizationId),
        ...(params.status ? [eq(correctionRequests.status, params.status)] : []),
        ...(isApprover ? [] : [eq(correctionRequests.userId, params.actor.id)]),
      ),
    )
    .orderBy(desc(correctionRequests.createdAt))
    .all();

  return rows.map(({ request, user }) => ({
    ...request,
    userName: user.name,
    employeeCode: user.employeeCode,
    approverName: request.approverId ? findUserName(db, request.approverId) : null,
  }));
}

function findUserName(db: AppDatabase, userId: string): string | null {
  return db.select().from(users).where(eq(users.id, userId)).get()?.name ?? null;
}

export interface DecisionParams {
  actor: Actor;
  requestId: string;
  comment?: string;
}

/** 修正申請を承認し、打刻に反映する */
export async function approveCorrectionRequest(
  db: AppDatabase,
  params: DecisionParams,
): Promise<CorrectionRequest> {
  const request = loadPendingRequest(db, params);

  const decidedAt = new Date().toISOString();
  db.update(correctionRequests)
    .set({
      status: 'approved',
      approverId: params.actor.id,
      decidedAt,
      decisionComment: params.comment ?? null,
    })
    .where(eq(correctionRequests.id, request.id))
    .run();

  replaceDayRecords(db, {
    organizationId: request.organizationId,
    userId: request.userId,
    workDate: request.workDate,
    clockIn: request.requestedClockIn
      ? `${request.workDate}T${request.requestedClockIn}:00`
      : null,
    clockOut: request.requestedClockOut
      ? toIsoAllowingOvernight(request.workDate, request.requestedClockOut)
      : null,
    breakMinutes: request.requestedBreakMinutes ?? 0,
  });

  writeAuditLog(db, {
    organizationId: request.organizationId,
    actorId: params.actor.id,
    action: 'correction.approve',
    targetType: 'correction_request',
    targetId: request.id,
    detail: { workDate: request.workDate, targetUserId: request.userId },
  });

  return { ...request, status: 'approved', approverId: params.actor.id, decidedAt };
}

/** 修正申請を却下する */
export async function rejectCorrectionRequest(
  db: AppDatabase,
  params: DecisionParams,
): Promise<CorrectionRequest> {
  const request = loadPendingRequest(db, params);

  const decidedAt = new Date().toISOString();
  db.update(correctionRequests)
    .set({
      status: 'rejected',
      approverId: params.actor.id,
      decidedAt,
      decisionComment: params.comment ?? null,
    })
    .where(eq(correctionRequests.id, request.id))
    .run();

  writeAuditLog(db, {
    organizationId: request.organizationId,
    actorId: params.actor.id,
    action: 'correction.reject',
    targetType: 'correction_request',
    targetId: request.id,
  });

  return { ...request, status: 'rejected', approverId: params.actor.id, decidedAt };
}

/** 自分の申請を取り下げる */
export async function cancelCorrectionRequest(
  db: AppDatabase,
  params: { actor: Actor; requestId: string },
): Promise<void> {
  const request = db
    .select()
    .from(correctionRequests)
    .where(eq(correctionRequests.id, params.requestId))
    .get();

  if (!request) throw new AppError('NOT_FOUND', '申請が見つかりません');
  assert(request.userId === params.actor.id, 'FORBIDDEN', '自分の申請のみ取り下げできます');
  assert(request.status === 'pending', 'ALREADY_DECIDED', '既に処理済みの申請です');

  db.update(correctionRequests)
    .set({ status: 'cancelled' })
    .where(eq(correctionRequests.id, request.id))
    .run();
}

function loadPendingRequest(db: AppDatabase, params: DecisionParams): CorrectionRequest {
  assert(can(params.actor.role, 'request:approve'), 'FORBIDDEN', '承認権限がありません');

  const request = db
    .select()
    .from(correctionRequests)
    .where(eq(correctionRequests.id, params.requestId))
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

/** 24 時以降の退勤時刻を翌日の ISO 日時に変換する */
function toIsoAllowingOvernight(workDate: string, hhmm: string): string {
  const minutes = parseHHmm(hhmm);
  if (minutes < 1440) return `${workDate}T${hhmm}:00`;

  const rest = minutes - 1440;
  const [y = '0', m = '1', d = '1'] = workDate.split('-');
  const next = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d) + 1));
  const date = [
    String(next.getUTCFullYear()).padStart(4, '0'),
    String(next.getUTCMonth() + 1).padStart(2, '0'),
    String(next.getUTCDate()).padStart(2, '0'),
  ].join('-');
  const hh = String(Math.floor(rest / 60)).padStart(2, '0');
  const mm = String(rest % 60).padStart(2, '0');
  return `${date}T${hh}:${mm}:00`;
}
