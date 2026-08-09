import { expect, type Page } from '@playwright/test';

export const ACCOUNTS = {
  admin: 'admin@sampleworks.co.jp',
  manager: 'manager@sampleworks.co.jp',
  member: 'tanaka@sampleworks.co.jp',
  member2: 'takahashi@sampleworks.co.jp',
  night: 'kato@sampleworks.co.jp',
} as const;

export const PASSWORD = 'Password123!';

export async function login(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  await page.fill('#email', email);
  await page.fill('#password', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL('**/dashboard');
  await expect(page.getByTestId('current-time')).toBeVisible();
}

export async function logout(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'ログアウト' }).click();
  await page.waitForURL('**/login');
}

/** ページ表示中に発生したコンソールエラーを収集する */
export function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('favicon')) {
      errors.push(message.text());
    }
  });
  return errors;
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

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = Date.UTC(y ?? 0, (m ?? 1) - 1, (d ?? 1)) + days * 86_400_000;
  const dt = new Date(t);
  return [
    String(dt.getUTCFullYear()).padStart(4, '0'),
    String(dt.getUTCMonth() + 1).padStart(2, '0'),
    String(dt.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

/** 直近の平日（土日を避ける） */
export function recentWeekday(offset = -1): string {
  let date = addDays(todayInTokyo(), offset);
  while ([0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay())) {
    date = addDays(date, -1);
  }
  return date;
}
