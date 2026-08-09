import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  SESSION_COOKIE_NAME,
  getSessionSecret,
  verifySessionToken,
  type SessionUser,
} from '@/server/auth/session';
import { can, type Permission } from '@/server/auth/rbac';
import type { Actor } from '@/server/services/context';

/** 現在のセッションを取得する。未ログインなら null。 */
export async function getSession(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token, getSessionSecret());
}

/** ログイン必須のページで使う。未ログインならログイン画面へ。 */
export async function requireSession(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) redirect('/login');
  return session;
}

/** 権限必須のページで使う。 */
export async function requirePermission(permission: Permission): Promise<SessionUser> {
  const session = await requireSession();
  if (!can(session.role, permission)) redirect('/dashboard');
  return session;
}

/** セッションからサービス層の Actor を作る。 */
export function toActor(session: SessionUser): Actor {
  return {
    id: session.id,
    organizationId: session.organizationId,
    role: session.role,
    name: session.name,
  };
}
