import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import type { Metadata } from 'next';
import { getDatabase } from '@/server/db/client';
import { authenticate } from '@/server/services/authService';
import { AppError } from '@/server/services/errors';
import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  createSessionToken,
  getSessionSecret,
} from '@/server/auth/session';
import { getSession } from '@/lib/session';
import { Alert, Field, buttonClass, inputClass } from '@/components/ui';

export const metadata: Metadata = { title: 'ログイン' };

const DEMO_ACCOUNTS = [
  { role: '管理者', email: 'admin@sampleworks.co.jp' },
  { role: '承認者', email: 'manager@sampleworks.co.jp' },
  { role: '一般社員', email: 'tanaka@sampleworks.co.jp' },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; email?: string }>;
}) {
  const params = await searchParams;
  const session = await getSession();
  if (session) redirect('/dashboard');

  async function login(formData: FormData) {
    'use server';

    const email = String(formData.get('email') ?? '');
    const password = String(formData.get('password') ?? '');

    try {
      const user = await authenticate(getDatabase(), { email, password });
      const token = await createSessionToken(user, getSessionSecret());
      const store = await cookies();
      store.set(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: SESSION_MAX_AGE_SECONDS,
        secure: process.env.NODE_ENV === 'production',
      });
    } catch (error) {
      const message =
        error instanceof AppError
          ? error.message
          : 'ログインに失敗しました。時間をおいて再度お試しください。';
      redirect(
        `/login?error=${encodeURIComponent(message)}&email=${encodeURIComponent(email)}`,
      );
    }

    redirect('/dashboard');
  }

  return (
    <div className="flex min-h-screen">
      <div className="hidden flex-1 flex-col justify-between bg-ink-900 p-12 text-white lg:flex">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-brand-500 text-lg font-black">
            勤
          </div>
          <div>
            <p className="text-lg font-bold">KintaiCloud</p>
            <p className="text-xs text-ink-400">Enterprise Attendance Suite</p>
          </div>
        </div>

        <div className="max-w-md">
          <h2 className="text-3xl leading-snug font-bold tracking-tight">
            法令に準拠した勤怠管理を、
            <br />
            すべての現場に。
          </h2>
          <ul className="mt-8 space-y-3.5 text-sm text-ink-300">
            {[
              '打刻から月次集計までを自動化し、1 分単位で正確に記録',
              '36 協定の上限（月 45 時間・年 720 時間）をリアルタイム監視',
              '打刻修正・休暇申請のワークフローと監査ログを標準搭載',
              '深夜・休日労働の割増対象時間を自動で区分集計',
            ].map((text) => (
              <li key={text} className="flex gap-2.5">
                <span
                  aria-hidden
                  className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand-400"
                />
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="text-xs text-ink-500">
          © 2026 SampleWorks Inc. — 労働基準法 32 条・36 条・39 条に対応
        </p>
      </div>

      <div className="flex flex-1 items-center justify-center bg-white px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <div className="flex size-9 items-center justify-center rounded-lg bg-brand-500 text-sm font-black text-white">
              勤
            </div>
            <p className="text-base font-bold text-ink-900">KintaiCloud</p>
          </div>

          <h1 className="text-2xl font-bold tracking-tight text-ink-900">ログイン</h1>
          <p className="mt-1.5 text-sm text-ink-500">
            社内アカウントで勤怠管理システムにアクセスします
          </p>

          {params.error ? (
            <div className="mt-5">
              <Alert tone="danger">{params.error}</Alert>
            </div>
          ) : null}

          <form action={login} className="mt-6 space-y-4">
            <Field label="メールアドレス" htmlFor="email" required>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="username"
                required
                defaultValue={params.email ?? ''}
                placeholder="you@company.co.jp"
                className={inputClass}
              />
            </Field>

            <Field label="パスワード" htmlFor="password" required>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                placeholder="••••••••"
                className={inputClass}
              />
            </Field>

            <button type="submit" className={buttonClass('primary', 'w-full')}>
              ログイン
            </button>
          </form>

          <div className="mt-8 rounded-xl border border-ink-200 bg-ink-50 p-4">
            <p className="text-xs font-semibold text-ink-700">デモアカウント</p>
            <dl className="mt-2 space-y-1">
              {DEMO_ACCOUNTS.map((account) => (
                <div key={account.email} className="flex justify-between gap-3 text-xs">
                  <dt className="text-ink-500">{account.role}</dt>
                  <dd className="font-mono text-ink-700">{account.email}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-xs text-ink-500">
              パスワードは共通で <code className="font-mono">Password123!</code>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
