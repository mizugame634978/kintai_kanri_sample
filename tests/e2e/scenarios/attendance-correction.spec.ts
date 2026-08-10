import { expect, test } from '@playwright/test';
import {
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
  switchTo,
} from './helpers';

// シナリオは前段の結果を引き継ぐため直列実行にする。
// 途中で失敗した場合は以降をスキップし、リトライ時は beforeAll から作り直す
// （＝毎回まっさらな専用法人でやり直される）。
test.describe.configure({ mode: 'serial' });


/**
 * シナリオ: 打刻漏れが複数日ある従業員が、まとめて修正申請を出し、
 *           承認を経て月次集計が正しく積み上がる。
 */
test.describe('シナリオ: 複数日の打刻漏れをまとめて修正する', () => {
  let tenant: Tenant;
  const month = lastMonth();
  /** 打刻済みの 5 日 */
  let punchedDays: string[];
  /** 打刻漏れの 3 日 */
  let missingDays: string[];

  test.beforeAll(() => {
    tenant = createTenant({ key: 'correction', memberCount: 1 });
    const days = recentWorkdays(lastMonthEnd(), 8);
    punchedDays = days.slice(0, 5);
    missingDays = days.slice(5);

    seedPunches(
      tenant,
      tenant.members[0]!.id,
      punchedDays.map((date) => ({
        date,
        clockIn: '09:00',
        clockOut: '18:00',
        breakMinutes: 60,
      })),
    );
  });

  test('打刻漏れの日は実績が空のまま集計される', async ({ page }) => {
    await loginAs(page, tenant.members[0]!.email);
    await page.goto(`/attendance?month=${month}`);

    await expectStat(page, '出勤日数', 5);
    await expectStat(page, '総労働時間', '40:00');

    for (const date of missingDays) {
      const row = attendanceRow(page, date);
      await expect(row).toContainText('出勤'); // 勤務区分は所定労働日
      await expect(row.locator('td').nth(5)).toHaveText('—'); // 実労働は空
    }
  });

  test('3 日分の修正を申請し、承認されると月次集計に反映される', async ({ page }) => {
    await loginAs(page, tenant.members[0]!.email);

    for (const date of missingDays) {
      await page.goto('/requests');
      await page.fill('#workDate', date);
      await page.fill('#clockIn', '09:00');
      await page.fill('#clockOut', '18:00');
      await page.fill('#breakMinutes', '60');
      await page.fill('#reason', `シナリオ: ${date} の打刻漏れ`);
      await page.getByTestId('submit-correction').click();
      await expect(page.getByTestId('correction-result')).toContainText('申請しました');
    }

    // 3 件とも承認待ちで並ぶ
    await expect(
      page.getByTestId('correction-history').locator('tr'),
    ).toHaveCount(3);

    // 承認者がまとめて承認する
    await switchTo(page, tenant.manager.email);
    for (const date of missingDays) {
      await page.goto('/approvals');
      await page
        .getByTestId('pending-corrections')
        .locator('li')
        .filter({ hasText: `シナリオ: ${date} の打刻漏れ` })
        .getByRole('button', { name: '承認' })
        .click();
      await expect(page.getByTestId('alert').first()).toContainText(
        '申請を承認しました',
      );
    }

    // 承認待ちが 0 件になる
    await page.goto('/approvals');
    await expect(page.getByText('承認待ちの打刻修正はありません')).toBeVisible();

    // 申請者の月次集計が 5 日 40 時間 -> 8 日 64 時間に増える
    await switchTo(page, tenant.members[0]!.email);
    await page.goto(`/attendance?month=${month}`);

    await expectStat(page, '出勤日数', 8);
    await expectStat(page, '総労働時間', '64:00');

    for (const date of missingDays) {
      const row = attendanceRow(page, date);
      await expect(row).toContainText('09:00');
      await expect(row).toContainText('18:00');
      await expect(row).toContainText('8:00');
    }
  });

  test('承認済みの申請は履歴に承認者とともに残る', async ({ page }) => {
    await loginAs(page, tenant.members[0]!.email);
    await page.goto('/requests');

    const history = page.getByTestId('correction-history');
    await expect(history.locator('tr')).toHaveCount(3);
    for (const date of missingDays) {
      const row = history.locator('tr').filter({ hasText: date });
      await expect(row).toContainText('承認済み');
      await expect(row).toContainText(tenant.manager.name);
    }
  });
});
