import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { users } from '@/server/db/schema';
import { hashPasswordSync, verifyPassword } from '@/server/auth/password';
import { createSessionToken, verifySessionToken } from '@/server/auth/session';
import { can, type Permission } from '@/server/auth/rbac';
import { authenticate } from '@/server/services/authService';
import { setupTestContext, type TestContext } from './fixtures';

const SECRET = 'test-secret-key-for-unit-tests-0123456789';

describe('パスワードハッシュ', () => {
  it('ハッシュは平文と一致しない', () => {
    const hash = hashPasswordSync('Password123!');
    expect(hash).not.toBe('Password123!');
    expect(hash.length).toBeGreaterThan(20);
  });

  it('正しいパスワードのみ検証を通る', async () => {
    const hash = hashPasswordSync('Password123!');
    await expect(verifyPassword('Password123!', hash)).resolves.toBe(true);
    await expect(verifyPassword('WrongPassword', hash)).resolves.toBe(false);
  });
});

describe('セッショントークン', () => {
  it('署名したトークンを検証できる', async () => {
    const token = await createSessionToken(
      {
        id: 'user-1',
        organizationId: 'org-1',
        role: 'member',
        name: '社員 一郎',
        email: 'member@test.example',
      },
      SECRET,
    );

    const session = await verifySessionToken(token, SECRET);
    expect(session?.id).toBe('user-1');
    expect(session?.role).toBe('member');
  });

  it('改ざんされたトークンは無効', async () => {
    const token = await createSessionToken(
      {
        id: 'user-1',
        organizationId: 'org-1',
        role: 'member',
        name: '社員 一郎',
        email: 'member@test.example',
      },
      SECRET,
    );

    expect(await verifySessionToken(`${token}x`, SECRET)).toBeNull();
  });

  it('別の鍵で署名されたトークンは無効', async () => {
    const token = await createSessionToken(
      {
        id: 'user-1',
        organizationId: 'org-1',
        role: 'member',
        name: '社員 一郎',
        email: 'member@test.example',
      },
      SECRET,
    );

    expect(await verifySessionToken(token, `${SECRET}-other`)).toBeNull();
  });
});

describe('RBAC', () => {
  const cases: Array<[Permission, boolean, boolean, boolean]> = [
    // 権限, admin, manager, member
    ['attendance:punch', true, true, true],
    ['request:create', true, true, true],
    ['request:approve', true, true, false],
    ['employee:manage', true, false, false],
    ['settings:manage', true, false, false],
    ['report:view_all', true, true, false],
    ['leave:grant', true, false, false],
  ];

  it.each(cases)('%s の権限が役割ごとに正しい', (permission, admin, manager, member) => {
    expect(can('admin', permission)).toBe(admin);
    expect(can('manager', permission)).toBe(manager);
    expect(can('member', permission)).toBe(member);
  });
});

describe('authenticate - ログイン', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await setupTestContext();
  });

  it('正しい資格情報でログインできる', async () => {
    const user = await authenticate(ctx.db, {
      email: 'member@test.example',
      password: 'Password123!',
    });

    expect(user.id).toBe(ctx.memberId);
    expect(user.role).toBe('member');
  });

  it('メールアドレスの大文字小文字は区別しない', async () => {
    const user = await authenticate(ctx.db, {
      email: 'Member@Test.Example',
      password: 'Password123!',
    });

    expect(user.id).toBe(ctx.memberId);
  });

  it('パスワードが違うとエラーになる', async () => {
    await expect(
      authenticate(ctx.db, { email: 'member@test.example', password: 'bad' }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('存在しないユーザーはエラーになる', async () => {
    await expect(
      authenticate(ctx.db, { email: 'nobody@test.example', password: 'Password123!' }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('退職者はログインできない', async () => {
    ctx.db
      .update(users)
      .set({ status: 'inactive' })
      .where(eq(users.email, 'member@test.example'))
      .run();

    await expect(
      authenticate(ctx.db, { email: 'member@test.example', password: 'Password123!' }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_INACTIVE' });
  });
});
