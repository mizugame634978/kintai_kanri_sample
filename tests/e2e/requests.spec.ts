import { expect, test } from '@playwright/test';
import { ACCOUNTS, collectPageErrors, login, recentWeekday } from './helpers';

test.describe('打刻修正申請と承認', () => {
  test('申請 -> 承認 -> 勤怠へ反映 の一連の流れが動作する', async ({ page }) => {
    const targetDate = recentWeekday(-9);

    // 一般社員が申請する
    await login(page, ACCOUNTS.member);
    await page.goto('/requests');

    await page.fill('#workDate', targetDate);
    await page.fill('#clockIn', '09:00');
    await page.fill('#clockOut', '20:00');
    await page.fill('#breakMinutes', '60');
    await page.fill('#reason', 'E2E テスト: 退勤打刻の漏れを修正');
    await page.getByTestId('submit-correction').click();

    await expect(page.getByTestId('correction-result')).toContainText('申請しました');
    await expect(page.getByTestId('correction-history')).toContainText('承認待ち');

    // 承認者が承認する
    await page.getByRole('button', { name: 'ログアウト' }).click();
    await page.waitForURL('**/login');
    await login(page, ACCOUNTS.manager);
    await page.goto('/approvals');

    const card = page
      .getByTestId('pending-corrections')
      .locator('li')
      .filter({ hasText: 'E2E テスト: 退勤打刻の漏れを修正' });
    await expect(card).toHaveCount(1);

    await card.getByRole('button', { name: '承認' }).click();
    await page.waitForURL('**/approvals**');
    await expect(page.getByTestId('alert').first()).toContainText('申請を承認しました');

    // 申請者の勤怠に反映されている（09:00-20:00 休憩 60 分 = 実労働 10:00）
    await page.getByRole('button', { name: 'ログアウト' }).click();
    await page.waitForURL('**/login');
    await login(page, ACCOUNTS.member);
    await page.goto(`/attendance?month=${targetDate.slice(0, 7)}`);

    const row = page.locator(`tr[data-date="${targetDate}"]`);
    await expect(row).toContainText('09:00');
    await expect(row).toContainText('20:00');
    await expect(row).toContainText('10:00');
  });

  test('理由が空だと送信できない（必須バリデーション）', async ({ page }) => {
    await login(page, ACCOUNTS.member);
    await page.goto('/requests');

    await page.fill('#reason', '');
    await page.getByTestId('submit-correction').click();

    // HTML の必須検証で送信がブロックされ、結果表示は出ない
    await expect(page.getByTestId('correction-result')).toHaveCount(0);
  });

  test('退勤が出勤より前の申請はエラーになる', async ({ page }) => {
    await login(page, ACCOUNTS.member);
    await page.goto('/requests');

    await page.fill('#workDate', recentWeekday(-2));
    await page.fill('#clockIn', '18:00');
    await page.fill('#clockOut', '09:00');
    await page.fill('#reason', 'E2E テスト: 逆転した時刻');
    await page.getByTestId('submit-correction').click();

    await expect(page.getByTestId('correction-result')).toContainText(
      '退勤時刻は出勤時刻より後にしてください',
    );
  });

  test('申請者自身は自分の申請を承認できない', async ({ page }) => {
    await login(page, ACCOUNTS.manager);
    await page.goto('/requests');

    await page.fill('#workDate', recentWeekday(-4));
    await page.fill('#reason', 'E2E テスト: 承認者自身の申請');
    await page.getByTestId('submit-correction').click();
    await expect(page.getByTestId('correction-result')).toContainText('申請しました');

    await page.goto('/approvals');
    const card = page
      .getByTestId('pending-corrections')
      .locator('li')
      .filter({ hasText: 'E2E テスト: 承認者自身の申請' })
      .first();

    await expect(card.getByText('自分の申請', { exact: true })).toBeVisible();
    await expect(card.getByRole('button', { name: '承認' })).toBeDisabled();
  });

  test('自分の申請を取り下げできる', async ({ page }) => {
    await login(page, ACCOUNTS.member);
    await page.goto('/requests');

    await page.fill('#workDate', recentWeekday(-12));
    await page.fill('#reason', 'E2E テスト: 取り下げる申請');
    await page.getByTestId('submit-correction').click();
    await expect(page.getByTestId('correction-result')).toContainText('申請しました');

    const row = page
      .getByTestId('correction-history')
      .locator('tr')
      .filter({ hasText: 'E2E テスト: 取り下げる申請' });
    await row.getByRole('button', { name: '取り下げ' }).click();

    await expect(
      page
        .getByTestId('correction-history')
        .locator('tr')
        .filter({ hasText: 'E2E テスト: 取り下げる申請' }),
    ).toContainText('取下げ');
  });
});

test.describe('休暇申請と承認', () => {
  test('休暇を申請すると承認待ちになり、承認で勤怠が有給になる', async ({ page }) => {
    const errors = collectPageErrors(page);
    // 未来の平日を選ぶ
    let target = recentWeekday(-1);
    const base = new Date();
    base.setDate(base.getDate() + 21);
    target = base.toISOString().slice(0, 10);
    while ([0, 6].includes(new Date(`${target}T00:00:00Z`).getUTCDay())) {
      const next = new Date(`${target}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      target = next.toISOString().slice(0, 10);
    }

    await login(page, ACCOUNTS.member);
    await page.goto('/requests');

    await page.selectOption('#leaveType', 'paid');
    await page.fill('#startDate', target);
    await page.fill('#endDate', target);
    await page.fill('#leaveReason', 'E2E テスト: 有給休暇の取得');
    await page.getByTestId('submit-leave').click();

    await expect(page.getByTestId('leave-result')).toContainText('申請しました');
    await expect(page.getByTestId('leave-history')).toContainText('承認待ち');

    await page.getByRole('button', { name: 'ログアウト' }).click();
    await page.waitForURL('**/login');
    await login(page, ACCOUNTS.manager);
    await page.goto('/approvals');

    const card = page
      .getByTestId('pending-leaves')
      .locator('li')
      .filter({ hasText: 'E2E テスト: 有給休暇の取得' });
    await card.getByRole('button', { name: '承認' }).click();
    await expect(page.getByTestId('alert').first()).toContainText('申請を承認しました');

    await page.getByRole('button', { name: 'ログアウト' }).click();
    await page.waitForURL('**/login');
    await login(page, ACCOUNTS.member);
    await page.goto(`/attendance?month=${target.slice(0, 7)}`);

    await expect(page.locator(`tr[data-date="${target}"]`)).toContainText('有給');
    expect(errors).toEqual([]);
  });

  test('有給残数を超える申請はエラーになる', async ({ page }) => {
    await login(page, ACCOUNTS.member);
    await page.goto('/requests');

    const start = new Date();
    start.setDate(start.getDate() + 40);
    const end = new Date(start);
    end.setDate(end.getDate() + 60);

    await page.selectOption('#leaveType', 'paid');
    await page.fill('#startDate', start.toISOString().slice(0, 10));
    await page.fill('#endDate', end.toISOString().slice(0, 10));
    await page.fill('#leaveReason', 'E2E テスト: 残数超過');
    await page.getByTestId('submit-leave').click();

    await expect(page.getByTestId('leave-result')).toContainText('有給残数が不足しています');
  });

  test('終了日が開始日より前だとエラーになる', async ({ page }) => {
    await login(page, ACCOUNTS.member);
    await page.goto('/requests');

    await page.fill('#startDate', '2027-03-10');
    await page.fill('#endDate', '2027-03-05');
    await page.fill('#leaveReason', 'E2E テスト: 日付が逆転');
    await page.getByTestId('submit-leave').click();

    await expect(page.getByTestId('leave-result')).toContainText(
      '終了日は開始日以降にしてください',
    );
  });
});
