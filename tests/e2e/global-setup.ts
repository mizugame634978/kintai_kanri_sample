import { execFileSync } from 'node:child_process';
import path from 'node:path';

/** E2E 専用の DB を毎回作り直してからテストを実行する */
export default function globalSetup(): void {
  const dbPath = path.join(process.cwd(), 'data', 'e2e.db');
  execFileSync('npx', ['tsx', 'scripts/seed.ts'], {
    env: { ...process.env, DATABASE_URL: dbPath },
    stdio: 'inherit',
  });
}
