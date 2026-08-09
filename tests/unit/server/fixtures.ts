import { createInMemoryDatabase, type AppDatabase } from '@/server/db/client';
import {
  departments,
  organizations,
  users,
  workSettings,
} from '@/server/db/schema';
import { hashPasswordSync } from '@/server/auth/password';

export interface TestContext {
  db: AppDatabase;
  organizationId: string;
  departmentId: string;
  adminId: string;
  managerId: string;
  memberId: string;
  otherMemberId: string;
}

export async function setupTestContext(): Promise<TestContext> {
  const db = createInMemoryDatabase();
  const organizationId = 'org-test';
  const departmentId = 'dept-test';

  db.insert(organizations)
    .values({ id: organizationId, name: 'テスト株式会社', code: 'TEST' })
    .run();
  db.insert(workSettings).values({ organizationId }).run();
  db.insert(departments)
    .values({ id: departmentId, organizationId, name: '開発部', code: 'DEV' })
    .run();

  const passwordHash = hashPasswordSync('Password123!');
  const base = {
    organizationId,
    departmentId,
    passwordHash,
    hireDate: '2020-04-01',
    status: 'active' as const,
  };

  db.insert(users)
    .values([
      {
        ...base,
        id: 'user-admin',
        employeeCode: 'E0001',
        name: '管理 太郎',
        email: 'admin@test.example',
        role: 'admin',
      },
      {
        ...base,
        id: 'user-manager',
        employeeCode: 'E0002',
        name: '承認 花子',
        email: 'manager@test.example',
        role: 'manager',
      },
      {
        ...base,
        id: 'user-member',
        employeeCode: 'E0003',
        name: '社員 一郎',
        email: 'member@test.example',
        role: 'member',
        managerId: 'user-manager',
      },
      {
        ...base,
        id: 'user-member2',
        employeeCode: 'E0004',
        name: '社員 二郎',
        email: 'member2@test.example',
        role: 'member',
        managerId: 'user-manager',
      },
    ])
    .run();

  return {
    db,
    organizationId,
    departmentId,
    adminId: 'user-admin',
    managerId: 'user-manager',
    memberId: 'user-member',
    otherMemberId: 'user-member2',
  };
}

export function actor(
  ctx: TestContext,
  who: 'admin' | 'manager' | 'member' | 'otherMember',
) {
  const map = {
    admin: { id: ctx.adminId, role: 'admin' as const },
    manager: { id: ctx.managerId, role: 'manager' as const },
    member: { id: ctx.memberId, role: 'member' as const },
    otherMember: { id: ctx.otherMemberId, role: 'member' as const },
  };
  return { ...map[who], organizationId: ctx.organizationId, name: who };
}
