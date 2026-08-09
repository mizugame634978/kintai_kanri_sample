import { SignJWT, jwtVerify } from 'jose';
import type { Role } from './rbac';

export interface SessionUser {
  id: string;
  organizationId: string;
  role: Role;
  name: string;
  email: string;
}

export const SESSION_COOKIE_NAME = 'kintai_session';
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 12;

function keyOf(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

/** セッション JWT を発行する */
export async function createSessionToken(
  user: SessionUser,
  secret: string,
): Promise<string> {
  return new SignJWT({
    organizationId: user.organizationId,
    role: user.role,
    name: user.name,
    email: user.email,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(keyOf(secret));
}

/** セッション JWT を検証する。無効なら null */
export async function verifySessionToken(
  token: string,
  secret: string,
): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, keyOf(secret));
    if (typeof payload.sub !== 'string') return null;
    return {
      id: payload.sub,
      organizationId: String(payload.organizationId),
      role: payload.role as Role,
      name: String(payload.name),
      email: String(payload.email),
    };
  } catch {
    return null;
  }
}

/** 署名鍵を取得する */
export function getSessionSecret(): string {
  return process.env.SESSION_SECRET ?? 'kintai-development-secret-key-change-me';
}
