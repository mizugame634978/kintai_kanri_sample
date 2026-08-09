import { beforeEach, describe, expect, it } from 'vitest';
import { getMonthlyAttendance, punch } from '@/server/services/attendanceService';
import { actor, setupTestContext, type TestContext } from './fixtures';

let ctx: TestContext;

beforeEach(async () => {
  ctx = await setupTestContext();
});

const me = () => actor(ctx, 'member');

async function workOneDay(date: string, from: string, to: string) {
  await punch(ctx.db, { actor: me(), type: 'clock_in', at: `${date}T${from}:00` });
  await punch(ctx.db, { actor: me(), type: 'break_start', at: `${date}T12:00:00` });
  await punch(ctx.db, { actor: me(), type: 'break_end', at: `${date}T13:00:00` });
  await punch(ctx.db, { actor: me(), type: 'clock_out', at: `${date}T${to}:00` });
}

describe('getMonthlyAttendance', () => {
  it('月内の全日付を返し、勤務実績を反映する', async () => {
    await workOneDay('2026-04-01', '09:00', '18:00');
    await workOneDay('2026-04-02', '09:00', '20:00');

    const result = await getMonthlyAttendance(ctx.db, {
      actor: me(),
      userId: ctx.memberId,
      month: '2026-04',
    });

    expect(result.days).toHaveLength(30);
    expect(result.summary.workingDays).toBe(2);
    expect(result.summary.totalWorkMinutes).toBe(480 + 600);
    expect(result.summary.legalOvertimeMinutes).toBe(120);
  });

  it('土日は法定休日として扱われ、休日出勤が区別される', async () => {
    // 2026-04-04 は土曜日
    await workOneDay('2026-04-04', '10:00', '16:00');

    const result = await getMonthlyAttendance(ctx.db, {
      actor: me(),
      userId: ctx.memberId,
      month: '2026-04',
    });

    expect(result.summary.holidayWorkDays).toBe(1);
    expect(result.summary.workingDays).toBe(0);
    expect(result.summary.holidayWorkMinutes).toBe(300);
  });

  it('36 協定の判定結果を含む', async () => {
    await workOneDay('2026-04-01', '09:00', '18:00');

    const result = await getMonthlyAttendance(ctx.db, {
      actor: me(),
      userId: ctx.memberId,
      month: '2026-04',
    });

    expect(result.compliance.level).toBe('ok');
    expect(result.compliance.month).toBe('2026-04');
  });

  it('残業が多い月は 36 協定の警告が出る', async () => {
    // 平日 10 日間、毎日 5 時間の残業（合計 50 時間）
    const weekdays = [
      '2026-04-01', '2026-04-02', '2026-04-03', '2026-04-06', '2026-04-07',
      '2026-04-08', '2026-04-09', '2026-04-10', '2026-04-13', '2026-04-14',
    ];
    for (const date of weekdays) {
      await workOneDay(date, '09:00', '23:00');
    }

    const result = await getMonthlyAttendance(ctx.db, {
      actor: me(),
      userId: ctx.memberId,
      month: '2026-04',
    });

    expect(result.summary.legalOvertimeMinutes).toBe(50 * 60);
    expect(result.compliance.violations.map((v) => v.code)).toContain(
      'MONTHLY_45H_EXCEEDED',
    );
  });
});
