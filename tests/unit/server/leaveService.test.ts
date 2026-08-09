import { beforeEach, describe, expect, it } from 'vitest';
import { getMonthlyAttendance } from '@/server/services/attendanceService';
import {
  approveLeaveRequest,
  createLeaveRequest,
  getLeaveBalance,
  grantPaidLeave,
  listLeaveRequests,
  rejectLeaveRequest,
} from '@/server/services/leaveService';
import { actor, setupTestContext, type TestContext } from './fixtures';

let ctx: TestContext;

beforeEach(async () => {
  ctx = await setupTestContext();
});

const me = () => actor(ctx, 'member');

async function grant(days = 20) {
  await grantPaidLeave(ctx.db, {
    actor: actor(ctx, 'admin'),
    userId: ctx.memberId,
    grantDate: '2026-04-01',
    days,
  });
}

describe('有給休暇の付与と残数', () => {
  it('管理者は有給を付与できる', async () => {
    await grant(20);

    const balance = await getLeaveBalance(ctx.db, {
      actor: me(),
      userId: ctx.memberId,
      asOf: '2026-04-10',
    });

    expect(balance.grantedDays).toBe(20);
    expect(balance.remainingDays).toBe(20);
  });

  it('一般社員は有給を付与できない', async () => {
    await expect(
      grantPaidLeave(ctx.db, {
        actor: me(),
        userId: ctx.memberId,
        grantDate: '2026-04-01',
        days: 20,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('休暇申請', () => {
  it('残数がある場合は申請できる', async () => {
    await grant();

    const request = await createLeaveRequest(ctx.db, {
      actor: me(),
      leaveType: 'paid',
      startDate: '2026-04-20',
      endDate: '2026-04-21',
      reason: '私用のため',
    });

    expect(request.status).toBe('pending');
    expect(request.days).toBe(2);
  });

  it('残数を超える申請はエラーになる', async () => {
    await grant(1);

    await expect(
      createLeaveRequest(ctx.db, {
        actor: me(),
        leaveType: 'paid',
        startDate: '2026-04-20',
        endDate: '2026-04-24',
        reason: '私用のため',
      }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_LEAVE_BALANCE' });
  });

  it('半休は 0.5 日として扱われる', async () => {
    await grant();

    const request = await createLeaveRequest(ctx.db, {
      actor: me(),
      leaveType: 'half_paid',
      startDate: '2026-04-20',
      endDate: '2026-04-20',
      reason: '通院',
    });

    expect(request.days).toBe(0.5);
  });

  it('終了日が開始日より前ならエラー', async () => {
    await grant();

    await expect(
      createLeaveRequest(ctx.db, {
        actor: me(),
        leaveType: 'paid',
        startDate: '2026-04-21',
        endDate: '2026-04-20',
        reason: '私用',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('特別休暇は有給残数を消費しない', async () => {
    const request = await createLeaveRequest(ctx.db, {
      actor: me(),
      leaveType: 'special',
      startDate: '2026-04-20',
      endDate: '2026-04-21',
      reason: '慶弔',
    });

    expect(request.status).toBe('pending');
  });
});

describe('休暇申請の承認', () => {
  it('承認すると勤怠に休暇として反映され、残数が減る', async () => {
    await grant();
    const request = await createLeaveRequest(ctx.db, {
      actor: me(),
      leaveType: 'paid',
      startDate: '2026-04-20',
      endDate: '2026-04-21',
      reason: '私用のため',
    });

    await approveLeaveRequest(ctx.db, {
      actor: actor(ctx, 'manager'),
      requestId: request.id,
    });

    const balance = await getLeaveBalance(ctx.db, {
      actor: me(),
      userId: ctx.memberId,
      asOf: '2026-04-30',
    });
    expect(balance.consumedDays).toBe(2);
    expect(balance.remainingDays).toBe(18);

    const monthly = await getMonthlyAttendance(ctx.db, {
      actor: me(),
      userId: ctx.memberId,
      month: '2026-04',
    });
    expect(monthly.summary.paidLeaveDays).toBe(2);
    expect(monthly.days.find((d) => d.workDate === '2026-04-20')?.dayType).toBe(
      'paid_leave',
    );
  });

  it('土日を含む期間でも休日は休暇として消費しない', async () => {
    await grant();
    // 2026-04-17(金) 〜 2026-04-20(月)
    const request = await createLeaveRequest(ctx.db, {
      actor: me(),
      leaveType: 'paid',
      startDate: '2026-04-17',
      endDate: '2026-04-20',
      reason: '連休',
    });

    expect(request.days).toBe(2);
  });

  it('却下された申請は残数を消費しない', async () => {
    await grant();
    const request = await createLeaveRequest(ctx.db, {
      actor: me(),
      leaveType: 'paid',
      startDate: '2026-04-20',
      endDate: '2026-04-21',
      reason: '私用のため',
    });

    await rejectLeaveRequest(ctx.db, {
      actor: actor(ctx, 'manager'),
      requestId: request.id,
      comment: '繁忙期のため',
    });

    const balance = await getLeaveBalance(ctx.db, {
      actor: me(),
      userId: ctx.memberId,
      asOf: '2026-04-30',
    });
    expect(balance.consumedDays).toBe(0);
    expect(balance.remainingDays).toBe(20);
  });

  it('承認者は未処理の休暇申請を一覧できる', async () => {
    await grant();
    await createLeaveRequest(ctx.db, {
      actor: me(),
      leaveType: 'paid',
      startDate: '2026-04-20',
      endDate: '2026-04-20',
      reason: '私用',
    });

    const list = await listLeaveRequests(ctx.db, {
      actor: actor(ctx, 'manager'),
      status: 'pending',
    });

    expect(list).toHaveLength(1);
    expect(list[0]?.userName).toBe('社員 一郎');
  });
});
