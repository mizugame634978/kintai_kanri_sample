import { eq, sql } from 'drizzle-orm';
import type { AppDatabase } from '@/server/db/client';
import { organizations, users } from '@/server/db/schema';
import { verifyPassword } from '@/server/auth/password';
import type { SessionUser } from '@/server/auth/session';
import { AppError } from './errors';
import { writeAuditLog } from './context';

export interface Credentials {
  email: string;
  password: string;
}

/** メールアドレスとパスワードで認証し、セッションに載せるユーザー情報を返す。 */
export async function authenticate(
  db: AppDatabase,
  credentials: Credentials,
): Promise<SessionUser> {
  const email = credentials.email.trim().toLowerCase();

  const user = db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`)
    .get();

  // ユーザー不在時もハッシュ照合を行い、応答時間から存在有無が漏れないようにする
  const hash = user?.passwordHash ?? '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidin';
  const matched = await verifyPassword(credentials.password, hash);

  if (!user || !matched) {
    throw new AppError('INVALID_CREDENTIALS', 'メールアドレスまたはパスワードが正しくありません');
  }

  if (user.status !== 'active') {
    throw new AppError('ACCOUNT_INACTIVE', 'このアカウントは無効化されています');
  }

  writeAuditLog(db, {
    organizationId: user.organizationId,
    actorId: user.id,
    action: 'auth.login',
    targetType: 'user',
    targetId: user.id,
  });

  return {
    id: user.id,
    organizationId: user.organizationId,
    role: user.role,
    name: user.name,
    email: user.email,
  };
}

/** テナント名を取得する */
export function getOrganizationName(db: AppDatabase, organizationId: string): string {
  const org = db
    .select()
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .get();
  return org?.name ?? '';
}
