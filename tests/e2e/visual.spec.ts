import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, collectPageErrors, login } from './helpers';

const SHOT_DIR = path.join(process.cwd(), 'screenshots');

const SCREENS = [
  { path: '/dashboard', name: 'ダッシュボード', heading: /さん$/ },
  { path: '/attendance', name: '勤怠一覧', heading: '勤怠一覧' },
  { path: '/requests', name: '申請', heading: '申請' },
  { path: '/approvals', name: '承認', heading: '承認' },
  { path: '/reports', name: '全社レポート', heading: '全社レポート' },
  { path: '/employees', name: '従業員管理', heading: '従業員管理' },
  { path: '/settings', name: '就業設定', heading: '就業設定' },
] as const;

/** ページ全体が横スクロールしていないことを確認する */
async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth };
  });
  expect(
    overflow.scrollWidth,
    `ページ本体が横方向にはみ出しています (${overflow.scrollWidth} > ${overflow.clientWidth})`,
  ).toBeLessThanOrEqual(overflow.clientWidth + 1);
}

/** 文字が要素からはみ出していないことを確認する */
async function expectNoClippedText(page: Page): Promise<void> {
  const clipped = await page.evaluate(() => {
    const bad: string[] = [];
    document.querySelectorAll('h1, h2, td, th, label, button, a').forEach((el) => {
      const style = getComputedStyle(el);
      if (style.overflow === 'visible' || style.overflowX === 'auto') return;
      if (el.scrollWidth > el.clientWidth + 2 && style.textOverflow !== 'ellipsis') {
        bad.push(`${el.tagName}: ${el.textContent?.slice(0, 30)}`);
      }
    });
    return bad;
  });
  expect(clipped, `文字が要素からはみ出しています: ${clipped.join(' / ')}`).toEqual([]);
}

test.beforeAll(() => {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
});

test.describe('画面表示（デスクトップ 1440px）', () => {
  for (const screen of SCREENS) {
    test(`${screen.name} が正しく描画される`, async ({ page }) => {
      const errors = collectPageErrors(page);
      await login(page, ACCOUNTS.admin);
      await page.goto(screen.path);
      await page.waitForLoadState('networkidle');

      await expect(page.getByRole('heading', { level: 1 })).toContainText(
        screen.heading,
      );
      await expectNoHorizontalOverflow(page);
      await expectNoClippedText(page);
      expect(errors, `コンソールエラー: ${errors.join(' / ')}`).toEqual([]);

      await page.screenshot({
        path: path.join(SHOT_DIR, `desktop-${screen.path.slice(1)}.png`),
        fullPage: true,
      });
    });
  }
});

test.describe('画面表示（モバイル 390px）', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  for (const screen of SCREENS) {
    test(`${screen.name} がモバイル幅で崩れない`, async ({ page }) => {
      const errors = collectPageErrors(page);
      await login(page, ACCOUNTS.admin);
      await page.goto(screen.path);
      await page.waitForLoadState('networkidle');

      await expect(page.getByRole('heading', { level: 1 })).toContainText(
        screen.heading,
      );
      await expectNoHorizontalOverflow(page);
      expect(errors, `コンソールエラー: ${errors.join(' / ')}`).toEqual([]);

      await page.screenshot({
        path: path.join(SHOT_DIR, `mobile-${screen.path.slice(1)}.png`),
        fullPage: true,
      });
    });
  }

  test('モバイルではナビゲーションが上部に切り替わる', async ({ page }) => {
    await login(page, ACCOUNTS.admin);
    await expect(
      page.getByRole('navigation', { name: 'モバイルナビゲーション' }),
    ).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'メインナビゲーション' }),
    ).toBeHidden();
  });
});

test.describe('ログイン画面の表示', () => {
  test('デスクトップとモバイルの両方で崩れない', async ({ page }) => {
    const errors = collectPageErrors(page);

    await page.goto('/login');
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: path.join(SHOT_DIR, 'desktop-login.png'), fullPage: true });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/login');
    await expectNoHorizontalOverflow(page);
    await expect(page.getByRole('heading', { name: 'ログイン' })).toBeVisible();
    await page.screenshot({ path: path.join(SHOT_DIR, 'mobile-login.png'), fullPage: true });

    expect(errors).toEqual([]);
  });
});
