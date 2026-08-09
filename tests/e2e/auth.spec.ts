import { expect, test } from '@playwright/test';
import { ACCOUNTS, PASSWORD, collectPageErrors, login, logout } from './helpers';

test.describe('認証', () => {
  test('未ログインでダッシュボードにアクセスするとログイン画面へ遷移する', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('heading', { name: 'ログイン' })).toBeVisible();
  });

  test('ログイン画面が正しく表示される', async ({ page }) => {
    const errors = collectPageErrors(page);
    await page.goto('/login');

    await expect(page.getByRole('heading', { name: 'ログイン' })).toBeVisible();
    await expect(page.locator('#email')).toBeVisible();
    await expect(page.locator('#password')).toBeVisible();
    await expect(page.getByText('デモアカウント')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('パスワードが誤っているとエラーが表示される', async ({ page }) => {
    await page.goto('/login');
    await page.fill('#email', ACCOUNTS.member);
    await page.fill('#password', 'wrong-password');
    await page.click('button[type="submit"]');

    await expect(page.getByTestId('alert').first()).toContainText(
      'メールアドレスまたはパスワードが正しくありません',
    );
    await expect(page).toHaveURL(/\/login/);
  });

  test('存在しないアカウントでもエラー内容は同じ（存在有無を漏らさない）', async ({ page }) => {
    await page.goto('/login');
    await page.fill('#email', 'nobody@sampleworks.co.jp');
    await page.fill('#password', PASSWORD);
    await page.click('button[type="submit"]');

    await expect(page.getByTestId('alert').first()).toContainText(
      'メールアドレスまたはパスワードが正しくありません',
    );
  });

  test('ログインとログアウトができる', async ({ page }) => {
    await login(page, ACCOUNTS.member);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('田中 一郎');

    await logout(page);
    await expect(page).toHaveURL(/\/login/);

    // ログアウト後は保護ページに戻れない
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });

  test('ログイン済みでログイン画面を開くとダッシュボードへ戻る', async ({ page }) => {
    await login(page, ACCOUNTS.member);
    await page.goto('/login');
    await expect(page).toHaveURL(/\/dashboard/);
  });
});

test.describe('権限制御', () => {
  test('一般社員には承認・管理メニューが表示されない', async ({ page }) => {
    await login(page, ACCOUNTS.member);
    const nav = page.getByRole('navigation', { name: 'メインナビゲーション' });

    await expect(nav.getByRole('link', { name: 'ダッシュボード' })).toBeVisible();
    await expect(nav.getByRole('link', { name: '勤怠一覧' })).toBeVisible();
    await expect(nav.getByRole('link', { name: '申請' })).toBeVisible();
    await expect(nav.getByRole('link', { name: '承認' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'レポート' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: '従業員管理' })).toHaveCount(0);
  });

  test('一般社員が管理画面へ直接アクセスするとダッシュボードへ戻される', async ({ page }) => {
    await login(page, ACCOUNTS.member);

    for (const path of ['/employees', '/settings', '/approvals', '/reports']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/dashboard/);
    }
  });

  test('承認者は承認とレポートを開けるが、従業員管理は開けない', async ({ page }) => {
    await login(page, ACCOUNTS.manager);
    const nav = page.getByRole('navigation', { name: 'メインナビゲーション' });

    await expect(nav.getByRole('link', { name: '承認' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'レポート' })).toBeVisible();
    await expect(nav.getByRole('link', { name: '従業員管理' })).toHaveCount(0);

    await page.goto('/employees');
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test('管理者はすべてのメニューを開ける', async ({ page }) => {
    await login(page, ACCOUNTS.admin);
    const nav = page.getByRole('navigation', { name: 'メインナビゲーション' });

    for (const label of ['承認', 'レポート', '従業員管理', '就業設定']) {
      await expect(nav.getByRole('link', { name: label })).toBeVisible();
    }
  });
});
