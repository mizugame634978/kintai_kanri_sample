import { expect, test } from '@playwright/test';
import {
  addDays,
  createTenant,
  recentWorkdays,
  seedPunches,
  type Tenant,
} from '../tenant-fixture';
import {
  attendanceRow,
  expectStat,
  lastMonth,
  lastMonthEnd,
  loginAs,
} from './helpers';

// シナリオは前段の結果を引き継ぐため直列実行にする。
// 途中で失敗した場合は以降をスキップし、リトライ時は beforeAll から作り直す
// （＝毎回まっさらな専用法人でやり直される）。
test.describe.configure({ mode: 'serial' });


/**
 * シナリオ: 遅番シフトの従業員が日をまたいで勤務し、
 *           深夜労働の割増対象時間が正しく集計される。
 *
 * 所定を 22:00-05:00 とした専用の法人を払い出す。
 */
test.describe('シナリオ: 深夜・日跨ぎ勤務を集計する', () => {
  let tenant: Tenant;
  const month = lastMonth();
  let shiftDays: string[];

  test.beforeAll(() => {
    tenant = createTenant({
      key: 'night',
      memberCount: 1,
      workSettings: {
        scheduledStartTime: '22:00',
        scheduledEndTime: '05:00',
        scheduledWorkMinutes: 360,
      },
    });

    shiftDays = recentWorkdays(lastMonthEnd(), 3);

    // 22:00 出勤 -> 翌 05:00 退勤（休憩 60 分）= 実労働 6 時間、すべて深夜帯
    seedPunches(
      tenant,
      tenant.members[0]!.id,
      shiftDays.map((date) => ({
        date,
        clockIn: '22:00',
        clockOut: '05:00',
        clockOutDayShift: 1,
        breakMinutes: 60,
      })),
    );
  });

  test('翌日の退勤打刻が出勤日の勤務として 29:00 表記で記録される', async ({ page }) => {
    await loginAs(page, tenant.members[0]!.email);
    await page.goto(`/attendance?month=${month}`);

    const row = attendanceRow(page, shiftDays[0]!);
    await expect(row).toContainText('22:00');
    await expect(row).toContainText('29:00'); // 翌 05:00 を 24 時超え表記で表示
    await expect(row).toContainText('6:00'); // 実労働
  });

  test('勤務時間がすべて深夜帯に含まれ、割増対象として集計される', async ({ page }) => {
    await loginAs(page, tenant.members[0]!.email);
    await page.goto(`/attendance?month=${month}`);

    await expectStat(page, '出勤日数', 3);
    await expectStat(page, '総労働時間', '18:00');
    await expectStat(page, '深夜労働', '18:00');
    // 所定 6 時間ちょうどのため残業は発生しない
    await expectStat(page, '時間外労働', '0:00');
  });

  test('所定どおりの勤務なので遅刻・早退・休憩不足の警告が出ない', async ({ page }) => {
    await loginAs(page, tenant.members[0]!.email);
    await page.goto(`/attendance?month=${month}`);

    await expect(page.getByText('警告なし')).toBeVisible();
    await expect(attendanceRow(page, shiftDays[0]!)).not.toContainText('遅刻');
  });

  test('日をまたぐ退勤が翌日の勤務として二重計上されない', async ({ page }) => {
    await loginAs(page, tenant.members[0]!.email);
    await page.goto(`/attendance?month=${month}`);

    // shiftDays は連続した所定労働日なので、初日の退勤打刻は 2 日目の日付に落ちる。
    // それでも各日の実労働は 6 時間のままで、勤務日数も 3 日を超えない。
    for (const date of shiftDays) {
      const row = attendanceRow(page, date);
      await expect(row.locator('td').nth(2)).toHaveText('22:00'); // 出勤
      await expect(row.locator('td').nth(3)).toHaveText('29:00'); // 退勤
      await expect(row.locator('td').nth(5)).toHaveText('6:00'); // 実労働
    }
    await expectStat(page, '出勤日数', 3);

    // 勤務前日には実績が入っていない
    const beforeFirst = addDays(shiftDays[0]!, -1);
    await expect(attendanceRow(page, beforeFirst).locator('td').nth(5)).toHaveText('—');
  });
});
