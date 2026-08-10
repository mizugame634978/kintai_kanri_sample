import { expect, test } from '@playwright/test';
import { addDays, createTenant, seedLeaveGrant, type Tenant } from '../tenant-fixture';
import { dayOfWeek } from '../../../src/domain/shared/time';
import { attendanceRow, expectStat, loginAs, switchTo, todayInTokyo } from './helpers';

// シナリオは前段の結果を引き継ぐため直列実行にする。
// 途中で失敗した場合は以降をスキップし、リトライ時は beforeAll から作り直す
// （＝毎回まっさらな専用法人でやり直される）。
test.describe.configure({ mode: 'serial' });


/**
 * シナリオ: 年 5 日の有給取得義務が未達の従業員が、
 *           連続休暇を申請・承認されることで義務を充足する。
 */
test.describe('シナリオ: 年 5 日の有給取得義務を充足する', () => {
  let tenant: Tenant;
  /** 未来の月曜〜金曜 */
  let start: string;
  let end: string;

  test.beforeAll(() => {
    tenant = createTenant({ key: 'leave', memberCount: 1 });
    seedLeaveGrant(tenant, tenant.members[0]!.id, {
      grantDate: addDays(todayInTokyo(), -180),
      days: 20,
    });

    // 2 週間以上先の月曜日を探す
    let cursor = addDays(todayInTokyo(), 14);
    while (dayOfWeek(cursor) !== 1) cursor = addDays(cursor, 1);
    start = cursor;
    end = addDays(cursor, 4); // 同じ週の金曜日
  });

  test('申請前は取得義務が 5 日不足している', async ({ page }) => {
    await loginAs(page, tenant.members[0]!.email);
    await page.goto('/requests');

    await expectStat(page, '有給残数', 20);
    await expectStat(page, '今年度の取得', 0);
    await expectStat(page, '取得義務の不足', 5);
  });

  test('5 日間の有給を申請し、承認されると義務が充足され残数が減る', async ({ page }) => {
    await loginAs(page, tenant.members[0]!.email);
    await page.goto('/requests');

    await page.selectOption('#leaveType', 'paid');
    await page.fill('#startDate', start);
    await page.fill('#endDate', end);
    await page.fill('#leaveReason', 'シナリオ: 連続休暇の取得');
    await page.getByTestId('submit-leave').click();

    await expect(page.getByTestId('leave-result')).toContainText('申請しました');
    // 土日を除いた 5 日として計上される
    await expect(
      page.getByTestId('leave-history').locator('tr').first(),
    ).toContainText('5');

    // 承認前は残数も義務も変わらない
    await expectStat(page, '有給残数', 20);
    await expectStat(page, '取得義務の不足', 5);

    // 承認者が承認する
    await switchTo(page, tenant.manager.email);
    await page.goto('/approvals');
    await page
      .getByTestId('pending-leaves')
      .locator('li')
      .filter({ hasText: 'シナリオ: 連続休暇の取得' })
      .getByRole('button', { name: '承認' })
      .click();
    await expect(page.getByTestId('alert').first()).toContainText('申請を承認しました');

    // 申請者に戻ると、残数が減り取得義務が解消されている
    await switchTo(page, tenant.members[0]!.email);
    await page.goto('/requests');

    await expectStat(page, '有給残数', 15);
    await expectStat(page, '今年度の取得', 5);
    await expectStat(page, '取得義務の不足', 0);
  });

  test('承認された 5 日は勤怠一覧で有給として扱われる', async ({ page }) => {
    await loginAs(page, tenant.members[0]!.email);
    await page.goto(`/attendance?month=${start.slice(0, 7)}`);

    for (let i = 0; i < 5; i += 1) {
      await expect(attendanceRow(page, addDays(start, i))).toContainText('有給');
    }
    // 土日は有給として消化されていない
    await expect(attendanceRow(page, addDays(start, 5))).toContainText('休日');
    await expectStat(page, '有給取得', 5);
  });

  test('残数を超える申請は受け付けられない', async ({ page }) => {
    await loginAs(page, tenant.members[0]!.email);
    await page.goto('/requests');

    // 残 15 日に対して 30 日超を申請する
    const longStart = addDays(todayInTokyo(), 60);
    await page.selectOption('#leaveType', 'paid');
    await page.fill('#startDate', longStart);
    await page.fill('#endDate', addDays(longStart, 45));
    await page.fill('#leaveReason', 'シナリオ: 残数超過の申請');
    await page.getByTestId('submit-leave').click();

    await expect(page.getByTestId('leave-result')).toContainText(
      '有給残数が不足しています',
    );
    await expectStat(page, '有給残数', 15);
  });
});
