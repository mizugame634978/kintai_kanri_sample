import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { AppDatabase } from '@/server/db/client';
import { auditLogs, workSettings } from '@/server/db/schema';
import { DEFAULT_WORK_RULES, toWorkRules } from '@/domain/attendance/workRules';
import type { WorkRules } from '@/domain/attendance/types';
import type { Role } from '@/server/auth/rbac';

export interface Actor {
  id: string;
  organizationId: string;
  role: Role;
  name?: string;
}

export function createId(): string {
  return randomUUID();
}

/** テナントの就業規則を取得する（未設定なら既定値） */
export function loadWorkRules(db: AppDatabase, organizationId: string): WorkRules {
  const row = db
    .select()
    .from(workSettings)
    .where(eq(workSettings.organizationId, organizationId))
    .get();

  return row ? toWorkRules(row) : DEFAULT_WORK_RULES;
}

/** 監査ログを記録する */
export function writeAuditLog(
  db: AppDatabase,
  params: {
    organizationId: string;
    actorId: string | null;
    action: string;
    targetType: string;
    targetId?: string | null;
    detail?: unknown;
  },
): void {
  db.insert(auditLogs)
    .values({
      id: createId(),
      organizationId: params.organizationId,
      actorId: params.actorId,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId ?? null,
      detail: params.detail === undefined ? null : JSON.stringify(params.detail),
    })
    .run();
}
