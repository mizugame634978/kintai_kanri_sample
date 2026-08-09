import { expect, test } from '@playwright/test';
import { ACCOUNTS, collectPageErrors, login, todayInTokyo } from './helpers';

test.describe('勤怠一覧', () => {
  test('当月の全日付と合計行が表示される', async ({ page }) => {
    const errors = collectPageErrors(page);
    await login(page, ACCOUNTS.member);
    await page.goto('/attendance');

    const today = todayInTokyo();
    const [year, month] = today.split('-');
    const daysInMonth = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();

    await expect(page.getByRole('heading', { name: '勤怠一覧' })).toBeVisible();
    await expect(page.locator('[data-testid="attendance-rows"] tr')).toHaveCount(
      daysInMonth,
    );
    await expect(page.getByText('合計')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('前月・翌月に移動できる', async ({ page }) => {
    await login(page, ACCOUNTS.member);
    await page.goto('/attendance');

    const heading = page.getByTestId('page-subtitle');
    const before = await heading.textContent();

    await page.getByRole('link', { name: '前月' }).click();
    await page.waitForLoadState('networkidle');
    await expect(heading).not.toHaveText(before ?? '');

    await page.getByRole('link', { name: '翌月' }).click();
    await page.waitForLoadState('networkidle');
    await expect(heading).toHaveText(before ?? '');
  });

  test('土日は休日として表示される', async ({ page }) => {
    await login(page, ACCOUNTS.member);
    await page.goto('/attendance');

    const today = todayInTokyo();
    const [year, month] = today.split('-');
    // 当月最初の土曜日を探す
    let saturday = '';
    for (let day = 1; day <= 7; day += 1) {
      const date = `${year}-${month}-${String(day).padStart(2, '0')}`;
      if (new Date(`${date}T00:00:00Z`).getUTCDay() === 6) {
        saturday = date;
        break;
      }
    }

    await expect(page.locator(`tr[data-date="${saturday}"]`)).toContainText('休日');
  });

  test('管理者は他の従業員の勤怠を参照できる', async ({ page }) => {
    await login(page, ACCOUNTS.admin);
    await page.goto('/attendance');

    await page.selectOption('#userId', 'u-dev-1');
    await page.getByRole('button', { name: '表示' }).click();
    await page.waitForLoadState('networkidle');

    await expect(page.getByTestId('page-subtitle')).toContainText('田中 一郎');
  });

  test('一般社員には従業員の切り替えが表示されない', async ({ page }) => {
    await login(page, ACCOUNTS.member);
    await page.goto('/attendance');

    await expect(page.locator('#userId')).toHaveCount(0);
  });

  test('CSV をダウンロードできる', async ({ page }) => {
    await login(page, ACCOUNTS.member);
    await page.goto('/attendance');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('link', { name: 'CSV 出力' }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/^attendance_E0101_\d{4}-\d{2}\.csv$/);
  });
});

test.describe('ダッシュボード', () => {
  test('主要な指標カードが表示される', async ({ page }) => {
    await login(page, ACCOUNTS.member);

    for (const label of ['今月の実労働', '時間外労働', '深夜労働', '有給残']) {
      await expect(page.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(page.getByText('36 協定 コンプライアンス')).toBeVisible();
    await expect(page.getByText('月間の時間外労働')).toBeVisible();
  });

  test('「自分の申請」には他人の申請が表示されない', async ({ page }) => {
    // 承認者・管理者は全社の申請を取得できるため、自分の分だけに絞られていることを確認する
    await login(page, ACCOUNTS.admin);

    const card = page.locator('section').filter({ hasText: '自分の申請' }).last();
    await expect(card).toContainText('承認待ちの申請はありません');
    await expect(card).not.toContainText('田中');
    await expect(card).not.toContainText('高橋');
  });

  test('36 協定のゲージにアクセシブルな進捗値が設定されている', async ({ page }) => {
    await login(page, ACCOUNTS.member);

    const progress = page.getByRole('progressbar').first();
    await expect(progress).toHaveAttribute('aria-valuemax', '100');
    await expect(progress).toHaveAttribute('aria-valuenow', /^\d+$/);
  });
});
