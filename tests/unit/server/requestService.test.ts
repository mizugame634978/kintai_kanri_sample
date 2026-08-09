import { beforeEach, describe, expect, it } from 'vitest';
import { getDailyDetail, punch } from '@/server/services/attendanceService';
import {
  approveCorrectionRequest,
  createCorrectionRequest,
  listCorrectionRequests,
  rejectCorrectionRequest,
} from '@/server/services/correctionService';
import { actor, setupTestContext, type TestContext } from './fixtures';

let ctx: TestContext;

beforeEach(async () => {
  ctx = await setupTestContext();
});

const me = () => actor(ctx, 'member');

describe('打刻修正申請', () => {
  it('申請を作成できる', async () => {
    const request = await createCorrectionRequest(ctx.db, {
      actor: me(),
      workDate: '2026-04-01',
      requestedClockIn: '09:00',
      requestedClockOut: '18:00',
      requestedBreakMinutes: 60,
      reason: '打刻を忘れたため',
    });

    expect(request.status).toBe('pending');
    expect(request.userId).toBe(ctx.memberId);
  });

  it('理由が空の申請はできない', async () => {
    await expect(
      createCorrectionRequest(ctx.db, {
        actor: me(),
        workDate: '2026-04-01',
        requestedClockIn: '09:00',
        requestedClockOut: '18:00',
        requestedBreakMinutes: 60,
        reason: '   ',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('退勤が出勤より前の申請はできない', async () => {
    await expect(
      createCorrectionRequest(ctx.db, {
        actor: me(),
        workDate: '2026-04-01',
        requestedClockIn: '18:00',
        requestedClockOut: '09:00',
        requestedBreakMinutes: 0,
        reason: '修正',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('承認されると打刻に反映される', async () => {
    const request = await createCorrectionRequest(ctx.db, {
      actor: me(),
      workDate: '2026-04-01',
      requestedClockIn: '09:00',
      requestedClockOut: '18:30',
      requestedBreakMinutes: 60,
      reason: '打刻漏れ',
    });

    await approveCorrectionRequest(ctx.db, {
      actor: actor(ctx, 'manager'),
      requestId: request.id,
      comment: '確認しました',
    });

    const detail = await getDailyDetail(ctx.db, {
      actor: me(),
      userId: ctx.memberId,
      workDate: '2026-04-01',
    });

    expect(detail.attendance.actualWorkMinutes).toBe(510);
    expect(detail.attendance.breakMinutes).toBe(60);
  });

  it('既存の打刻がある日でも承認すると上書きされる', async () => {
    await punch(ctx.db, { actor: me(), type: 'clock_in', at: '2026-04-01T10:00:00' });
    await punch(ctx.db, { actor: me(), type: 'clock_out', at: '2026-04-01T17:00:00' });

    const request = await createCorrectionRequest(ctx.db, {
      actor: me(),
      workDate: '2026-04-01',
      requestedClockIn: '09:00',
      requestedClockOut: '18:00',
      requestedBreakMinutes: 60,
      reason: '実際は 9 時出社',
    });
    await approveCorrectionRequest(ctx.db, {
      actor: actor(ctx, 'manager'),
      requestId: request.id,
    });

    const detail = await getDailyDetail(ctx.db, {
      actor: me(),
      userId: ctx.memberId,
      workDate: '2026-04-01',
    });

    expect(detail.attendance.clockInMinutes).toBe(540);
    expect(detail.attendance.clockOutMinutes).toBe(1080);
    expect(detail.attendance.actualWorkMinutes).toBe(480);
  });

  it('一般社員は承認できない', async () => {
    const request = await createCorrectionRequest(ctx.db, {
      actor: me(),
      workDate: '2026-04-01',
      requestedClockIn: '09:00',
      requestedClockOut: '18:00',
      requestedBreakMinutes: 60,
      reason: '打刻漏れ',
    });

    await expect(
      approveCorrectionRequest(ctx.db, {
        actor: actor(ctx, 'otherMember'),
        requestId: request.id,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('申請者自身は承認できない', async () => {
    const request = await createCorrectionRequest(ctx.db, {
      actor: actor(ctx, 'manager'),
      workDate: '2026-04-01',
      requestedClockIn: '09:00',
      requestedClockOut: '18:00',
      requestedBreakMinutes: 60,
      reason: '打刻漏れ',
    });

    await expect(
      approveCorrectionRequest(ctx.db, {
        actor: actor(ctx, 'manager'),
        requestId: request.id,
      }),
    ).rejects.toMatchObject({ code: 'SELF_APPROVAL_FORBIDDEN' });
  });

  it('却下すると打刻は変更されない', async () => {
    const request = await createCorrectionRequest(ctx.db, {
      actor: me(),
      workDate: '2026-04-01',
      requestedClockIn: '09:00',
      requestedClockOut: '18:00',
      requestedBreakMinutes: 60,
      reason: '打刻漏れ',
    });

    const rejected = await rejectCorrectionRequest(ctx.db, {
      actor: actor(ctx, 'manager'),
      requestId: request.id,
      comment: '根拠が不十分です',
    });

    expect(rejected.status).toBe('rejected');

    const detail = await getDailyDetail(ctx.db, {
      actor: me(),
      userId: ctx.memberId,
      workDate: '2026-04-01',
    });
    expect(detail.attendance.state).toBe('not_started');
  });

  it('処理済みの申請は再承認できない', async () => {
    const request = await createCorrectionRequest(ctx.db, {
      actor: me(),
      workDate: '2026-04-01',
      requestedClockIn: '09:00',
      requestedClockOut: '18:00',
      requestedBreakMinutes: 60,
      reason: '打刻漏れ',
    });
    await approveCorrectionRequest(ctx.db, {
      actor: actor(ctx, 'manager'),
      requestId: request.id,
    });

    await expect(
      approveCorrectionRequest(ctx.db, {
        actor: actor(ctx, 'manager'),
        requestId: request.id,
      }),
    ).rejects.toMatchObject({ code: 'ALREADY_DECIDED' });
  });

  it('承認者は未処理の申請一覧を取得できる', async () => {
    await createCorrectionRequest(ctx.db, {
      actor: me(),
      workDate: '2026-04-01',
      requestedClockIn: '09:00',
      requestedClockOut: '18:00',
      requestedBreakMinutes: 60,
      reason: '打刻漏れ',
    });
    await createCorrectionRequest(ctx.db, {
      actor: actor(ctx, 'otherMember'),
      workDate: '2026-04-02',
      requestedClockIn: '09:00',
      requestedClockOut: '18:00',
      requestedBreakMinutes: 60,
      reason: '打刻漏れ',
    });

    const list = await listCorrectionRequests(ctx.db, {
      actor: actor(ctx, 'manager'),
      status: 'pending',
    });

    expect(list).toHaveLength(2);
    expect(list[0]?.userName).toBeTruthy();
  });

  it('一般社員は自分の申請だけを取得する', async () => {
    await createCorrectionRequest(ctx.db, {
      actor: me(),
      workDate: '2026-04-01',
      requestedClockIn: '09:00',
      requestedClockOut: '18:00',
      requestedBreakMinutes: 60,
      reason: '打刻漏れ',
    });
    await createCorrectionRequest(ctx.db, {
      actor: actor(ctx, 'otherMember'),
      workDate: '2026-04-02',
      requestedClockIn: '09:00',
      requestedClockOut: '18:00',
      requestedBreakMinutes: 60,
      reason: '打刻漏れ',
    });

    const list = await listCorrectionRequests(ctx.db, { actor: me() });

    expect(list).toHaveLength(1);
    expect(list[0]?.userId).toBe(ctx.memberId);
  });
});
