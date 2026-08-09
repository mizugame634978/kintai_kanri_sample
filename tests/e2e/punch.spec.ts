import { expect, test } from '@playwright/test';
import { ACCOUNTS, collectPageErrors, login } from './helpers';

test.describe('打刻', () => {
  test('未出勤の状態では出勤ボタンだけが押せる', async ({ page }) => {
    await login(page, ACCOUNTS.member);

    await expect(page.getByTestId('attendance-state-label')).toHaveText('未出勤');
    await expect(page.getByTestId('punch-clock_in')).toBeEnabled();
    await expect(page.getByTestId('punch-clock_out')).toBeDisabled();
    await expect(page.getByTestId('punch-break_start')).toBeDisabled();
    await expect(page.getByTestId('punch-break_end')).toBeDisabled();
  });

  test('出勤 -> 休憩開始 -> 休憩終了 -> 退勤 の一連の打刻ができる', async ({ page }) => {
    const errors = collectPageErrors(page);
    await login(page, ACCOUNTS.member2);

    await page.getByTestId('punch-clock_in').click();
    await expect(page.getByTestId('punch-result')).toContainText('出勤を記録しました');
    await expect(page.getByTestId('attendance-state-label')).toHaveText('勤務中');
    await expect(page.getByTestId('punch-clock_in')).toBeDisabled();
    await expect(page.getByTestId('punch-break_start')).toBeEnabled();

    await page.getByTestId('punch-break_start').click();
    await expect(page.getByTestId('attendance-state-label')).toHaveText('休憩中');
    await expect(page.getByTestId('punch-clock_out')).toBeDisabled();
    await expect(page.getByTestId('punch-break_end')).toBeEnabled();

    await page.getByTestId('punch-break_end').click();
    await expect(page.getByTestId('attendance-state-label')).toHaveText('勤務中');

    await page.getByTestId('punch-clock_out').click();
    await expect(page.getByTestId('punch-result')).toContainText('退勤を記録しました');
    await expect(page.getByTestId('attendance-state-label')).toHaveText('退勤済み');

    // すべての打刻ボタンが押せなくなる
    for (const type of ['clock_in', 'clock_out', 'break_start', 'break_end']) {
      await expect(page.getByTestId(`punch-${type}`)).toBeDisabled();
    }

    // 本日の記録に反映される
    await expect(page.getByText('本日の記録')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('打刻するとリロード後も状態が保持される', async ({ page }) => {
    await login(page, ACCOUNTS.night);

    await page.getByTestId('punch-clock_in').click();
    await expect(page.getByTestId('attendance-state-label')).toHaveText('勤務中');

    await page.reload();
    await expect(page.getByTestId('attendance-state-label')).toHaveText('勤務中');
    await expect(page.getByTestId('punch-clock_in')).toBeDisabled();
  });

  test('打刻が勤怠一覧の当日行に反映される', async ({ page }) => {
    await login(page, ACCOUNTS.manager);
    await page.getByTestId('punch-clock_in').click();
    await expect(page.getByTestId('attendance-state-label')).toHaveText('勤務中');

    await page.getByRole('link', { name: '勤怠一覧を開く' }).click();
    await page.waitForURL('**/attendance**');

    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tokyo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    const row = page.locator(`tr[data-date="${today}"]`);
    await expect(row).toHaveCount(1);
    // 出勤時刻が入っている（退勤前なので実労働は未確定）
    await expect(row).not.toContainText('未出勤');
  });

  test('現在時刻が表示され、1 秒ごとに更新される', async ({ page }) => {
    await login(page, ACCOUNTS.admin);

    const clock = page.getByTestId('current-time');
    await expect(clock).toHaveText(/^\d{2}:\d{2}:\d{2}$/);

    const first = await clock.textContent();
    await expect(async () => {
      expect(await clock.textContent()).not.toBe(first);
    }).toPass({ timeout: 5000 });
  });
});
