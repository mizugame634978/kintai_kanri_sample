import { expect, test } from '@playwright/test';
import { ACCOUNTS, PASSWORD, collectPageErrors, login, todayInTokyo } from './helpers';

test.describe('レポート', () => {
  test('全社の月次集計が表示される', async ({ page }) => {
    const errors = collectPageErrors(page);
    await login(page, ACCOUNTS.admin);
    await page.goto('/reports');

    await expect(page.getByRole('heading', { name: '全社レポート' })).toBeVisible();
    await expect(page.getByText('対象人数')).toBeVisible();

    const rows = page.locator('[data-testid="report-rows"] tr');
    expect(await rows.count()).toBeGreaterThan(5);
    expect(errors).toEqual([]);
  });

  test('部署で絞り込める', async ({ page }) => {
    await login(page, ACCOUNTS.admin);
    await page.goto('/reports');

    const allCount = await page.locator('[data-testid="report-rows"] tr').count();

    await page.selectOption('#departmentId', { label: 'プロダクト開発部' });
    await page.getByRole('button', { name: '絞り込む' }).click();
    await page.waitForLoadState('networkidle');

    const filtered = await page.locator('[data-testid="report-rows"] tr').count();
    expect(filtered).toBeLessThan(allCount);
    expect(filtered).toBeGreaterThan(0);
  });

  test('従業員名から勤怠一覧へ遷移できる', async ({ page }) => {
    await login(page, ACCOUNTS.admin);
    await page.goto('/reports');

    await page.locator('[data-testid="report-rows"] a').first().click();
    await page.waitForURL('**/attendance**');
    await expect(page.getByRole('heading', { name: '勤怠一覧' })).toBeVisible();
  });

  test('全社サマリの CSV をダウンロードできる', async ({ page }) => {
    await login(page, ACCOUNTS.admin);
    await page.goto('/reports');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('link', { name: 'CSV 出力' }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(
      /^attendance_summary_\d{4}-\d{2}\.csv$/,
    );
  });
});

test.describe('従業員管理', () => {
  test('従業員一覧が表示される', async ({ page }) => {
    const errors = collectPageErrors(page);
    await login(page, ACCOUNTS.admin);
    await page.goto('/employees');

    await expect(page.getByRole('heading', { name: '従業員管理' })).toBeVisible();
    const rows = page.locator('[data-testid="employee-rows"] tr');
    expect(await rows.count()).toBeGreaterThan(5);
    expect(errors).toEqual([]);
  });

  test('従業員を登録するとログインできるようになる', async ({ page }) => {
    const suffix = String(Date.now()).slice(-6);
    const email = `e2e${suffix}@sampleworks.co.jp`;

    await login(page, ACCOUNTS.admin);
    await page.goto('/employees');

    await page.fill('#employeeCode', `E9${suffix}`);
    await page.fill('#name', `E2E 太郎${suffix}`);
    await page.fill('#newEmail', email);
    await page.fill('#password', PASSWORD);
    await page.fill('#hireDate', todayInTokyo());
    await page.getByRole('button', { name: '従業員を登録する' }).click();

    await expect(page.getByTestId('alert').first()).toContainText('従業員を登録しました');
    await expect(page.getByTestId('employee-rows')).toContainText(email);

    await page.getByRole('button', { name: 'ログアウト' }).click();
    await page.waitForURL('**/login');
    await login(page, email);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      `E2E 太郎${suffix}`,
    );
  });

  test('重複したメールアドレスは登録できない', async ({ page }) => {
    await login(page, ACCOUNTS.admin);
    await page.goto('/employees');

    await page.fill('#employeeCode', 'E9999');
    await page.fill('#name', '重複 テスト');
    await page.fill('#newEmail', ACCOUNTS.member);
    await page.fill('#password', PASSWORD);
    await page.getByRole('button', { name: '従業員を登録する' }).click();

    await expect(page.getByTestId('alert').first()).toContainText(
      'このメールアドレスは既に登録されています',
    );
  });

  test('有給を付与すると残数が増える', async ({ page }) => {
    await login(page, ACCOUNTS.admin);
    await page.goto('/employees');

    const row = page
      .locator('[data-testid="employee-rows"] tr')
      .filter({ hasText: 'E0303' });
    const before = Number(
      (await row.locator('td').nth(6).textContent())?.replace(/[^\d.]/g, '') ?? 0,
    );

    await page.selectOption('#grantUserId', 'u-cs-3');
    await page.fill('#days', '3');
    await page.getByRole('button', { name: '有給を付与する' }).click();

    await expect(page.getByTestId('alert').first()).toContainText('有給休暇を付与しました');

    const after = Number(
      (
        await page
          .locator('[data-testid="employee-rows"] tr')
          .filter({ hasText: 'E0303' })
          .locator('td')
          .nth(6)
          .textContent()
      )?.replace(/[^\d.]/g, '') ?? 0,
    );
    expect(after).toBe(before + 3);
  });
});

test.describe('就業設定', () => {
  test('設定を保存できる', async ({ page }) => {
    const errors = collectPageErrors(page);
    await login(page, ACCOUNTS.admin);
    await page.goto('/settings');

    await expect(page.getByRole('heading', { name: '就業設定' })).toBeVisible();

    await page.selectOption('#roundingUnitMinutes', '15');
    await page.getByTestId('save-settings').click();

    await expect(page.getByTestId('alert').first()).toContainText('就業設定を保存しました');
    await expect(page.locator('#roundingUnitMinutes')).toHaveValue('15');

    // 元に戻す
    await page.selectOption('#roundingUnitMinutes', '1');
    await page.getByTestId('save-settings').click();
    await expect(page.locator('#roundingUnitMinutes')).toHaveValue('1');
    expect(errors).toEqual([]);
  });

  test('所定労働時間に不正な値を入れると保存できない', async ({ page }) => {
    await login(page, ACCOUNTS.admin);
    await page.goto('/settings');

    await page.fill('#scheduledWorkMinutes', '900');
    await page.getByTestId('save-settings').click();

    // ブラウザの max 検証で送信がブロックされる
    await expect(page.locator('#scheduledWorkMinutes')).toHaveValue('900');
    await expect(page.getByText('就業設定を保存しました')).toHaveCount(0);
  });

  test('法定ルールと会社休日が表示される', async ({ page }) => {
    await login(page, ACCOUNTS.admin);
    await page.goto('/settings');

    await expect(page.getByText('法定ルール（固定）')).toBeVisible();
    await expect(page.getByText('36 協定 年間上限（特別条項）')).toBeVisible();
    await expect(page.getByText('会社休日・祝日')).toBeVisible();
  });
});
