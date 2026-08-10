import { expect, type Page } from '@playwright/test';
import { monthRange, shiftMonth } from '../../../src/domain/shared/time';
import { TENANT_PASSWORD } from '../tenant-fixture';

/**
 * シナリオ内でアカウントを切り替えてログインする。
 *
 * ログアウト直後の /login をそのまま操作すると、ハイドレーション完了時に
 * フォームが初期化されて送信が失われることがある。
 * 毎回明示的に遷移し、フォームが操作可能になってから入力する。
 */
export async function loginAs(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  await page.locator('#email').waitFor({ state: 'visible' });
  await page.fill('#email', email);
  await page.fill('#password', TENANT_PASSWORD);
  await Promise.all([
    page.waitForURL('**/dashboard'),
    page.click('button[type="submit"]'),
  ]);
}

/** 現在のセッションからログアウトし、別アカウントでログインし直す */
export async function switchTo(page: Page, email: string): Promise<void> {
  await page.getByRole('button', { name: 'ログアウト' }).click();
  await page.waitForURL('**/login');
  await loginAs(page, email);
}

/** 指標カードの値を取得する */
export function stat(page: Page, label: string) {
  return page.getByTestId(`stat-${label}`).getByTestId('stat-value');
}

export async function expectStat(
  page: Page,
  label: string,
  value: string | number,
): Promise<void> {
  await expect(stat(page, label)).toHaveText(String(value));
}

/** Asia/Tokyo の今日 (YYYY-MM-DD) */
export function todayInTokyo(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** 集計対象として安定して使える「先月」 */
export function lastMonth(): string {
  return shiftMonth(todayInTokyo().slice(0, 7), -1);
}

/** 先月の末日 */
export function lastMonthEnd(): string {
  return monthRange(lastMonth()).end;
}

/** 勤怠一覧の指定日の行 */
export function attendanceRow(page: Page, date: string) {
  return page.locator(`tr[data-date="${date}"]`);
}
