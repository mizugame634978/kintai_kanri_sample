import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema';

export type AppDatabase = ReturnType<typeof drizzle<typeof schema>>;

const MIGRATIONS_FOLDER = path.join(process.cwd(), 'drizzle');

/** SQLite 接続を生成し、マイグレーションを適用する。 */
export function createDatabase(url: string): AppDatabase {
  if (url !== ':memory:') {
    fs.mkdirSync(path.dirname(url), { recursive: true });
  }

  const sqlite = new Database(url);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');

  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return db;
}

let cached: AppDatabase | undefined;

/** アプリケーション全体で共有する DB 接続を返す。 */
export function getDatabase(): AppDatabase {
  if (!cached) {
    cached = createDatabase(process.env.DATABASE_URL ?? path.join(process.cwd(), 'data', 'kintai.db'));
  }
  return cached;
}

/** テスト用のインメモリ DB を生成する。 */
export function createInMemoryDatabase(): AppDatabase {
  return createDatabase(':memory:');
}

export { schema };
