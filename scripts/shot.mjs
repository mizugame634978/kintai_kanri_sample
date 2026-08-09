/**
 * 画面のスクリーンショットを撮って目視確認するための開発用スクリプト。
 *   node scripts/shot.mjs <path> [outName] [--user=email] [--full]
 */
import { chromium } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const args = process.argv.slice(2);
const target = args[0] ?? '/dashboard';
const outName = args[1] ?? (target.replace(/\W+/g, '_').replace(/^_|_$/g, '') || 'root');
const userArg = args.find((a) => a.startsWith('--user='));
const email = userArg ? userArg.split('=')[1] : 'admin@sampleworks.co.jp';
const full = args.includes('--full');
const base = process.env.BASE_URL ?? 'http://127.0.0.1:3000';

const outDir = path.join(process.cwd(), 'screenshots');
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium',
  args: ['--lang=ja-JP'],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'ja-JP',
  timezoneId: 'Asia/Tokyo',
  deviceScaleFactor: 1,
});
const page = await context.newPage();
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push(String(err)));

if (target !== '/login') {
  await page.goto(`${base}/login`, { waitUntil: 'networkidle' });
  await page.fill('#email', email);
  await page.fill('#password', 'Password123!');
  await page.click('button[type="submit"]');
  await page.waitForURL('**/dashboard', { timeout: 20000 });
}

await page.goto(`${base}${target}`, { waitUntil: 'networkidle' });
await page.waitForTimeout(700);

const file = path.join(outDir, `${outName}.png`);
await page.screenshot({ path: file, fullPage: full });

console.log(`saved: ${file}`);
if (errors.length) {
  console.log('--- console errors ---');
  for (const e of errors) console.log(e);
} else {
  console.log('no console errors');
}

await browser.close();
