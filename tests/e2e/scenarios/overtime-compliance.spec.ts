import { expect, test } from '@playwright/test';
import {
  createTenant,
  recentWorkdays,
  seedPunches,
  type Tenant,
} from '../tenant-fixture';
import { expectStat, lastMonth, lastMonthEnd, loginAs } from './helpers';

// シナリオは前段の結果を引き継ぐため直列実行にする。
// 途中で失敗した場合は以降をスキップし、リトライ時は beforeAll から作り直す
// （＝毎回まっさらな専用法人でやり直される）。
test.describe.configure({ mode: 'serial' });


/**
 * シナリオ: 残業の積み上がりが 36 協定の上限を超え、
 *           管理者が全社レポートで検知して対象者の明細まで辿る。
 *
 * 専用の法人を払い出すため、他のテストのデータとは干渉しない。
 */
test.describe('シナリオ: 36 協定の上限超過を検知する', () => {
  let tenant: Tenant;
  const month = lastMonth();
  /** 1 日あたり 5 時間の残業を 10 日 = 月 50 時間 */
  let overtimeDays: string[];

  test.beforeAll(() => {
    tenant = createTenant({ key: 'overtime', memberCount: 2 });
    overtimeDays = recentWorkdays(lastMonthEnd(), 10);

    // 主役の従業員: 09:00-23:00（休憩 60 分）= 実労働 13 時間 → 残業 5 時間/日
    seedPunches(
      tenant,
      tenant.members[0]!.id,
      overtimeDays.map((date) => ({
        date,
        clockIn: '09:00',
        clockOut: '23:00',
        breakMinutes: 60,
      })),
    );

    // 比較対象の従業員: 定時勤務のみ（アラート対象にならないこと確認用）
    seedPunches(
      tenant,
      tenant.members[1]!.id,
      overtimeDays.map((date) => ({
        date,
        clockIn: '09:00',
        clockOut: '18:00',
        breakMinutes: 60,
      })),
    );
  });

  test('本人のダッシュボードと勤怠一覧に残業 50 時間が反映される', async ({ page }) => {
    await loginAs(page, tenant.members[0]!.email);
    await page.goto(`/attendance?month=${month}`);

    await expectStat(page, '出勤日数', 10);
    await expectStat(page, '総労働時間', '130:00');
    await expectStat(page, '時間外労働', '50:00');

    // 個別の日も 13 時間労働・5 時間残業になっている
    const row = page.locator(`tr[data-date="${overtimeDays[0]}"]`);
    await expect(row).toContainText('13:00');
    await expect(row).toContainText('5:00');
  });

  test('管理者の全社レポートで 36 協定の警告が上がる', async ({ page }) => {
    await loginAs(page, tenant.admin.email);
    await page.goto(`/reports?month=${month}`);

    // 要注意の対象は残業した 1 名だけ
    await expectStat(page, '36 協定 要注意', 1);
    await expectStat(page, '総時間外労働', '50:00');

    const alertSection = page
      .locator('section')
      .filter({ hasText: '36 協定 アラート' });
    await expect(alertSection).toContainText(tenant.members[0]!.name);
    await expect(alertSection).toContainText('原則上限');
    // 定時勤務の従業員はアラートに含まれない
    await expect(alertSection).not.toContainText(tenant.members[1]!.name);

    // 一覧の該当行が「警告」になっている
    const row = page
      .locator('[data-testid="report-rows"] tr')
      .filter({ hasText: tenant.members[0]!.employeeCode });
    await expect(row).toContainText('50:00');
    await expect(row).toContainText('警告');
  });

  test('レポートから対象者の勤怠明細へ辿り、CSV を出力できる', async ({ page }) => {
    await loginAs(page, tenant.admin.email);
    await page.goto(`/reports?month=${month}`);

    await page
      .locator('[data-testid="report-rows"] tr')
      .filter({ hasText: tenant.members[0]!.employeeCode })
      .getByRole('link')
      .click();

    await page.waitForURL('**/attendance**');
    await expect(page.getByTestId('page-subtitle')).toContainText(
      tenant.members[0]!.name,
    );
    await expectStat(page, '時間外労働', '50:00');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('link', { name: 'CSV 出力' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain(month);
  });

  test('長時間労働の日は勤怠一覧で要確認として警告される', async ({ page }) => {
    await loginAs(page, tenant.members[0]!.email);
    await page.goto(`/attendance?month=${month}`);

    // 1 日 13 時間労働は長時間労働の警告対象（10 日分）
    await expect(page.getByText('要確認 10 日')).toBeVisible();
    await expect(
      page.locator(`tr[data-date="${overtimeDays[0]}"]`),
    ).toContainText('実労働');
  });
});
