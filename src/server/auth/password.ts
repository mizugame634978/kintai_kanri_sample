import bcrypt from 'bcryptjs';

const SALT_ROUNDS = 10;

/** パスワードをハッシュ化する（同期版。シード・テスト用） */
export function hashPasswordSync(plain: string): string {
  return bcrypt.hashSync(plain, SALT_ROUNDS);
}

/** パスワードをハッシュ化する */
export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, SALT_ROUNDS);
}

/** 平文とハッシュを照合する */
export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(plain, hash);
  } catch {
    return false;
  }
}
