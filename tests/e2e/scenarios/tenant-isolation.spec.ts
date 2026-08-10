import { expect, test } from '@playwright/test';
import {
  createTenant,
  recentWorkdays,
  seedLeaveGrant,
  seedPunches,
  type Tenant,
} from '../tenant-fixture';
import { expectStat, lastMonth, lastMonthEnd, loginAs, todayInTokyo } from './helpers';

// シナリオは前段の結果を引き継ぐため直列実行にする。
// 途中で失敗した場合は以降をスキップし、リトライ時は beforeAll から作り直す
// （＝毎回まっさらな専用法人でやり直される）。
test.describe.configure({ mode: 'serial' });


/**
 * シナリオ: 同じシステム上に 2 つの法人が同居している状態で、
 *           一方の管理者が他方のデータに一切到達できないことを確認する。
 */
test.describe('シナリオ: 法人をまたぐデータ分離', () => {
  let acme: Tenant;
  let other: Tenant;
  const month = lastMonth();

  test.beforeAll(() => {
    acme = createTenant({ key: 'iso-acme', memberCount: 1 });
    other = createTenant({ key: 'iso-other', memberCount: 1 });

    const days = recentWorkdays(lastMonthEnd(), 5);
    seedPunches(
      other,
      other.members[0]!.id,
      days.map((date) => ({
        date,
        clockIn: '09:00',
        clockOut: '21:00',
        breakMinutes: 60,
      })),
    );
    seedLeaveGrant(other, other.members[0]!.id, {
      grantDate: todayInTokyo(),
      days: 20,
    });
  });

  test('全社レポートに他法人の従業員は現れない', async ({ page }) => {
    await loginAs(page, acme.admin.email);
    await page.goto(`/reports?month=${month}`);

    const rows = page.getByTestId('report-rows');
    await expect(rows).toContainText(acme.members[0]!.employeeCode);
    await expect(rows).not.toContainText(other.members[0]!.employeeCode);
    await expect(rows).not.toContainText(other.members[0]!.name);

    // 自法人には残業実績がないため、要注意者も 0 名のまま
    await expectStat(page, '対象人数', 3);
    await expectStat(page, '36 協定 要注意', 0);
  });

  test('従業員管理に他法人の従業員は現れない', async ({ page }) => {
    await loginAs(page, acme.admin.email);
    await page.goto('/employees');

    const rows = page.getByTestId('employee-rows');
    await expect(rows).toContainText(acme.members[0]!.email);
    await expect(rows).not.toContainText(other.members[0]!.email);
  });

  test('他法人の従業員 ID を URL で直接指定しても勤怠を覗けない', async ({ page }) => {
    await loginAs(page, acme.admin.email);
    await page.goto(`/attendance?month=${month}&userId=${other.members[0]!.id}`);

    // 他法人の ID は無視され、自分自身の勤怠にフォールバックする
    await expect(page.getByTestId('page-subtitle')).toContainText(acme.admin.name);
    await expect(page.getByTestId('page-subtitle')).not.toContainText(
      other.members[0]!.name,
    );
    await expectStat(page, '総労働時間', '0:00');
  });

  test('従業員切り替えの選択肢に他法人の従業員は含まれない', async ({ page }) => {
    await loginAs(page, acme.admin.email);
    await page.goto('/attendance');

    const options = await page.locator('#userId option').allTextContents();
    expect(options.join(' ')).toContain(acme.members[0]!.employeeCode);
    expect(options.join(' ')).not.toContain(other.members[0]!.employeeCode);
  });

  test('他法人の従業員から出された申請は承認一覧に現れない', async ({ page }) => {
    // 他法人の従業員が休暇を申請する
    await loginAs(page, other.members[0]!.email);
    await page.goto('/requests');
    await page.selectOption('#leaveType', 'paid');
    const target = recentWorkdays(lastMonthEnd(), 1)[0]!;
    await page.fill('#startDate', target);
    await page.fill('#endDate', target);
    await page.fill('#leaveReason', 'シナリオ: 他法人からの申請');
    await page.getByTestId('submit-leave').click();
    await expect(page.getByTestId('leave-result')).toContainText('申請しました');

    // 別法人の承認者には見えない
    await page.getByRole('button', { name: 'ログアウト' }).click();
    await page.waitForURL('**/login');
    await loginAs(page, acme.manager.email);
    await page.goto('/approvals');

    await expect(page.getByText('承認待ちの休暇申請はありません')).toBeVisible();
    await expect(page.locator('main')).not.toContainText('シナリオ: 他法人からの申請');
  });
});
