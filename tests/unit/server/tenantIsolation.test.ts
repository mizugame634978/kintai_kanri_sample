import { beforeEach, describe, expect, it } from 'vitest';
import {
  getDailyDetail,
  getMonthlyAttendance,
  punch,
} from '@/server/services/attendanceService';
import { getLeaveBalance, grantPaidLeave } from '@/server/services/leaveService';
import { updateEmployee } from '@/server/services/employeeService';
import { departments, organizations, users, workSettings } from '@/server/db/schema';
import { hashPasswordSync } from '@/server/auth/password';
import { actor, setupTestContext, type TestContext } from './fixtures';

let ctx: TestContext;
/** 別テナント（他社）の従業員 ID */
const OTHER_ORG_ID = 'org-other';
const OTHER_USER_ID = 'user-other-member';

beforeEach(async () => {
  ctx = await setupTestContext();

  // 同じ DB 上に別テナントを用意する
  ctx.db
    .insert(organizations)
    .values({ id: OTHER_ORG_ID, name: '他社株式会社', code: 'OTHER' })
    .run();
  ctx.db.insert(workSettings).values({ organizationId: OTHER_ORG_ID }).run();
  ctx.db
    .insert(departments)
    .values({ id: 'dept-other', organizationId: OTHER_ORG_ID, name: '営業部', code: 'S1' })
    .run();
  ctx.db
    .insert(users)
    .values({
      id: OTHER_USER_ID,
      organizationId: OTHER_ORG_ID,
      employeeCode: 'X0001',
      name: '他社 社員',
      email: 'member@other.example',
      passwordHash: hashPasswordSync('Password123!'),
      role: 'member',
      departmentId: 'dept-other',
      hireDate: '2020-04-01',
      status: 'active',
    })
    .run();
});

describe('テナント分離 - 勤怠の参照', () => {
  it('管理者でも他テナントの従業員の日次勤怠は参照できない', async () => {
    await expect(
      getDailyDetail(ctx.db, {
        actor: actor(ctx, 'admin'),
        userId: OTHER_USER_ID,
        workDate: '2026-04-01',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('管理者でも他テナントの従業員の月次勤怠は参照できない', async () => {
    await expect(
      getMonthlyAttendance(ctx.db, {
        actor: actor(ctx, 'admin'),
        userId: OTHER_USER_ID,
        month: '2026-04',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('承認者でも他テナントの従業員の勤怠は参照できない', async () => {
    await expect(
      getMonthlyAttendance(ctx.db, {
        actor: actor(ctx, 'manager'),
        userId: OTHER_USER_ID,
        month: '2026-04',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('自テナントの従業員は従来どおり参照できる', async () => {
    const detail = await getDailyDetail(ctx.db, {
      actor: actor(ctx, 'admin'),
      userId: ctx.memberId,
      workDate: '2026-04-01',
    });
    expect(detail.user.id).toBe(ctx.memberId);
  });
});

describe('テナント分離 - 更新操作', () => {
  it('他テナントの従業員に代理打刻はできない', async () => {
    await expect(
      punch(ctx.db, {
        actor: actor(ctx, 'admin'),
        userId: OTHER_USER_ID,
        type: 'clock_in',
        at: '2026-04-01T09:00:00',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('他テナントの従業員に有給を付与できない', async () => {
    await expect(
      grantPaidLeave(ctx.db, {
        actor: actor(ctx, 'admin'),
        userId: OTHER_USER_ID,
        grantDate: '2026-04-01',
        days: 10,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('他テナントの従業員の有給残数は参照できない', async () => {
    await expect(
      getLeaveBalance(ctx.db, {
        actor: actor(ctx, 'admin'),
        userId: OTHER_USER_ID,
        asOf: '2026-04-01',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('他テナントの従業員の役割は変更できない（従来から防止済み）', async () => {
    await expect(
      updateEmployee(ctx.db, {
        actor: actor(ctx, 'admin'),
        userId: OTHER_USER_ID,
        role: 'admin',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
