import { beforeEach, describe, expect, it } from 'vitest';
import { punch, getDailyDetail } from '@/server/services/attendanceService';
import { AppError } from '@/server/services/errors';
import { auditLogs } from '@/server/db/schema';
import { actor, setupTestContext, type TestContext } from './fixtures';

let ctx: TestContext;

beforeEach(async () => {
  ctx = await setupTestContext();
});

const me = () => actor(ctx, 'member');

describe('punch - 打刻', () => {
  it('出勤打刻が記録される', async () => {
    const result = await punch(ctx.db, {
      actor: me(),
      type: 'clock_in',
      at: '2026-04-01T09:00:00',
    });

    expect(result.record.type).toBe('clock_in');
    expect(result.record.workDate).toBe('2026-04-01');
    expect(result.state).toBe('working');
  });

  it('二重の出勤打刻はエラーになる', async () => {
    await punch(ctx.db, { actor: me(), type: 'clock_in', at: '2026-04-01T09:00:00' });

    await expect(
      punch(ctx.db, { actor: me(), type: 'clock_in', at: '2026-04-01T09:05:00' }),
    ).rejects.toMatchObject({ code: 'ALREADY_CLOCKED_IN' });
  });

  it('出勤していないのに退勤はできない', async () => {
    await expect(
      punch(ctx.db, { actor: me(), type: 'clock_out', at: '2026-04-01T18:00:00' }),
    ).rejects.toBeInstanceOf(AppError);
  });

  it('出勤 -> 休憩開始 -> 休憩終了 -> 退勤 の流れが記録される', async () => {
    await punch(ctx.db, { actor: me(), type: 'clock_in', at: '2026-04-01T09:00:00' });
    const onBreak = await punch(ctx.db, {
      actor: me(),
      type: 'break_start',
      at: '2026-04-01T12:00:00',
    });
    expect(onBreak.state).toBe('on_break');

    const back = await punch(ctx.db, {
      actor: me(),
      type: 'break_end',
      at: '2026-04-01T13:00:00',
    });
    expect(back.state).toBe('working');

    const done = await punch(ctx.db, {
      actor: me(),
      type: 'clock_out',
      at: '2026-04-01T18:00:00',
    });
    expect(done.state).toBe('finished');

    const detail = await getDailyDetail(ctx.db, {
      actor: me(),
      userId: ctx.memberId,
      workDate: '2026-04-01',
    });
    expect(detail.attendance.actualWorkMinutes).toBe(480);
    expect(detail.attendance.breakMinutes).toBe(60);
    expect(detail.records).toHaveLength(4);
  });

  it('休憩中に重ねて休憩開始はできない', async () => {
    await punch(ctx.db, { actor: me(), type: 'clock_in', at: '2026-04-01T09:00:00' });
    await punch(ctx.db, { actor: me(), type: 'break_start', at: '2026-04-01T12:00:00' });

    await expect(
      punch(ctx.db, { actor: me(), type: 'break_start', at: '2026-04-01T12:10:00' }),
    ).rejects.toMatchObject({ code: 'ALREADY_ON_BREAK' });
  });

  it('休憩していないのに休憩終了はできない', async () => {
    await punch(ctx.db, { actor: me(), type: 'clock_in', at: '2026-04-01T09:00:00' });

    await expect(
      punch(ctx.db, { actor: me(), type: 'break_end', at: '2026-04-01T12:00:00' }),
    ).rejects.toMatchObject({ code: 'NOT_ON_BREAK' });
  });

  it('休憩中は退勤できない', async () => {
    await punch(ctx.db, { actor: me(), type: 'clock_in', at: '2026-04-01T09:00:00' });
    await punch(ctx.db, { actor: me(), type: 'break_start', at: '2026-04-01T12:00:00' });

    await expect(
      punch(ctx.db, { actor: me(), type: 'clock_out', at: '2026-04-01T18:00:00' }),
    ).rejects.toMatchObject({ code: 'BREAK_NOT_ENDED' });
  });

  it('退勤後に再度退勤はできない', async () => {
    await punch(ctx.db, { actor: me(), type: 'clock_in', at: '2026-04-01T09:00:00' });
    await punch(ctx.db, { actor: me(), type: 'clock_out', at: '2026-04-01T18:00:00' });

    await expect(
      punch(ctx.db, { actor: me(), type: 'clock_out', at: '2026-04-01T18:05:00' }),
    ).rejects.toMatchObject({ code: 'ALREADY_CLOCKED_OUT' });
  });

  it('日をまたぐ退勤は出勤日の勤務として記録される', async () => {
    await punch(ctx.db, { actor: me(), type: 'clock_in', at: '2026-04-01T22:00:00' });
    const out = await punch(ctx.db, {
      actor: me(),
      type: 'clock_out',
      at: '2026-04-02T02:00:00',
    });

    expect(out.record.workDate).toBe('2026-04-01');

    const detail = await getDailyDetail(ctx.db, {
      actor: me(),
      userId: ctx.memberId,
      workDate: '2026-04-01',
    });
    expect(detail.attendance.actualWorkMinutes).toBe(240);
    expect(detail.attendance.nightWorkMinutes).toBe(240);
  });

  it('打刻は監査ログに残る', async () => {
    await punch(ctx.db, { actor: me(), type: 'clock_in', at: '2026-04-01T09:00:00' });

    const logs = ctx.db.select().from(auditLogs).all();
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.some((l) => l.action === 'attendance.punch')).toBe(true);
  });
});

describe('getDailyDetail - 参照権限', () => {
  it('一般社員は他人の勤怠を参照できない', async () => {
    await expect(
      getDailyDetail(ctx.db, {
        actor: me(),
        userId: ctx.otherMemberId,
        workDate: '2026-04-01',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('管理者は他人の勤怠を参照できる', async () => {
    const detail = await getDailyDetail(ctx.db, {
      actor: actor(ctx, 'admin'),
      userId: ctx.memberId,
      workDate: '2026-04-01',
    });

    expect(detail.attendance.workDate).toBe('2026-04-01');
  });
});
