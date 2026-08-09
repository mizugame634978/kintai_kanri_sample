import { and, asc, eq, sql } from 'drizzle-orm';
import type { AppDatabase } from '@/server/db/client';
import { departments, users, workSettings, type User } from '@/server/db/schema';
import { can, type Role } from '@/server/auth/rbac';
import { hashPassword } from '@/server/auth/password';
import { AppError, assert } from './errors';
import { createId, writeAuditLog, type Actor } from './context';

export interface EmployeeView {
  id: string;
  employeeCode: string;
  name: string;
  email: string;
  role: Role;
  departmentId: string | null;
  departmentName: string | null;
  hireDate: string;
  status: User['status'];
}

/** 従業員一覧を取得する */
export async function listEmployees(
  db: AppDatabase,
  params: { actor: Actor; includeInactive?: boolean },
): Promise<EmployeeView[]> {
  assert(
    can(params.actor.role, 'report:view_all'),
    'FORBIDDEN',
    '従業員一覧を参照する権限がありません',
  );

  return db
    .select({ user: users, department: departments })
    .from(users)
    .leftJoin(departments, eq(departments.id, users.departmentId))
    .where(
      and(
        eq(users.organizationId, params.actor.organizationId),
        ...(params.includeInactive ? [] : [eq(users.status, 'active')]),
      ),
    )
    .orderBy(asc(users.employeeCode))
    .all()
    .map(({ user, department }) => ({
      id: user.id,
      employeeCode: user.employeeCode,
      name: user.name,
      email: user.email,
      role: user.role,
      departmentId: user.departmentId,
      departmentName: department?.name ?? null,
      hireDate: user.hireDate,
      status: user.status,
    }));
}

export interface CreateEmployeeParams {
  actor: Actor;
  employeeCode: string;
  name: string;
  email: string;
  password: string;
  role: Role;
  departmentId: string | null;
  hireDate: string;
}

/** 従業員を登録する（管理者のみ） */
export async function createEmployee(
  db: AppDatabase,
  params: CreateEmployeeParams,
): Promise<EmployeeView> {
  assert(can(params.actor.role, 'employee:manage'), 'FORBIDDEN', '従業員を登録する権限がありません');
  assert(params.name.trim().length > 0, 'VALIDATION_ERROR', '氏名を入力してください');
  assert(params.employeeCode.trim().length > 0, 'VALIDATION_ERROR', '社員番号を入力してください');
  assert(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(params.email), 'VALIDATION_ERROR', 'メールアドレスの形式が不正です');
  assert(params.password.length >= 8, 'VALIDATION_ERROR', 'パスワードは 8 文字以上にしてください');
  assert(/^\d{4}-\d{2}-\d{2}$/.test(params.hireDate), 'VALIDATION_ERROR', '入社日の形式が不正です');

  const email = params.email.trim().toLowerCase();
  const duplicated = db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`)
    .get();
  if (duplicated) {
    throw new AppError('CONFLICT', 'このメールアドレスは既に登録されています');
  }

  const duplicatedCode = db
    .select()
    .from(users)
    .where(
      and(
        eq(users.organizationId, params.actor.organizationId),
        eq(users.employeeCode, params.employeeCode.trim()),
      ),
    )
    .get();
  if (duplicatedCode) {
    throw new AppError('CONFLICT', 'この社員番号は既に登録されています');
  }

  const id = createId();
  db.insert(users)
    .values({
      id,
      organizationId: params.actor.organizationId,
      employeeCode: params.employeeCode.trim(),
      name: params.name.trim(),
      email,
      passwordHash: await hashPassword(params.password),
      role: params.role,
      departmentId: params.departmentId,
      hireDate: params.hireDate,
      status: 'active',
    })
    .run();

  writeAuditLog(db, {
    organizationId: params.actor.organizationId,
    actorId: params.actor.id,
    action: 'employee.create',
    targetType: 'user',
    targetId: id,
    detail: { employeeCode: params.employeeCode, role: params.role },
  });

  const created = (await listEmployees(db, { actor: params.actor })).find((e) => e.id === id);
  if (!created) throw new AppError('NOT_FOUND', '登録した従業員が見つかりません');
  return created;
}

/** 従業員の在籍状態・役割を更新する */
export async function updateEmployee(
  db: AppDatabase,
  params: {
    actor: Actor;
    userId: string;
    role?: Role;
    status?: User['status'];
    departmentId?: string | null;
  },
): Promise<void> {
  assert(can(params.actor.role, 'employee:manage'), 'FORBIDDEN', '従業員を更新する権限がありません');

  const target = db.select().from(users).where(eq(users.id, params.userId)).get();
  if (!target) throw new AppError('NOT_FOUND', '従業員が見つかりません');
  assert(
    target.organizationId === params.actor.organizationId,
    'FORBIDDEN',
    '他組織の従業員は操作できません',
  );

  db.update(users)
    .set({
      ...(params.role ? { role: params.role } : {}),
      ...(params.status ? { status: params.status } : {}),
      ...(params.departmentId !== undefined ? { departmentId: params.departmentId } : {}),
    })
    .where(eq(users.id, params.userId))
    .run();

  writeAuditLog(db, {
    organizationId: params.actor.organizationId,
    actorId: params.actor.id,
    action: 'employee.update',
    targetType: 'user',
    targetId: params.userId,
    detail: { role: params.role, status: params.status },
  });
}

/** 部署一覧 */
export function listDepartments(db: AppDatabase, organizationId: string) {
  return db
    .select()
    .from(departments)
    .where(eq(departments.organizationId, organizationId))
    .orderBy(asc(departments.code))
    .all();
}

/** 就業設定を更新する */
export async function updateWorkSettings(
  db: AppDatabase,
  params: {
    actor: Actor;
    scheduledWorkMinutes: number;
    scheduledStartTime: string;
    scheduledEndTime: string;
    roundingUnitMinutes: number;
    monthlyOvertimeLimitMinutes: number;
    nightStartTime: string;
    nightEndTime: string;
  },
): Promise<void> {
  assert(can(params.actor.role, 'settings:manage'), 'FORBIDDEN', '設定を変更する権限がありません');
  assert(
    params.scheduledWorkMinutes > 0 && params.scheduledWorkMinutes <= 720,
    'VALIDATION_ERROR',
    '所定労働時間の値が不正です',
  );
  assert(
    [1, 5, 10, 15, 30].includes(params.roundingUnitMinutes),
    'VALIDATION_ERROR',
    '丸め単位は 1・5・10・15・30 分のいずれかにしてください',
  );

  db.update(workSettings)
    .set({
      scheduledWorkMinutes: params.scheduledWorkMinutes,
      scheduledStartTime: params.scheduledStartTime,
      scheduledEndTime: params.scheduledEndTime,
      roundingUnitMinutes: params.roundingUnitMinutes,
      monthlyOvertimeLimitMinutes: params.monthlyOvertimeLimitMinutes,
      nightStartTime: params.nightStartTime,
      nightEndTime: params.nightEndTime,
    })
    .where(eq(workSettings.organizationId, params.actor.organizationId))
    .run();

  writeAuditLog(db, {
    organizationId: params.actor.organizationId,
    actorId: params.actor.id,
    action: 'settings.update',
    targetType: 'work_settings',
    targetId: params.actor.organizationId,
  });
}
