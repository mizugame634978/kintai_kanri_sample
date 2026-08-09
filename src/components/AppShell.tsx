'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import type { ReactNode } from 'react';
import { ROLE_LABELS, type Role } from '@/server/auth/rbac';

export interface NavItem {
  href: string;
  label: string;
  icon: ReactNode;
  badge?: number;
}

export function AppShell({
  user,
  organizationName,
  navItems,
  children,
}: {
  user: { name: string; email: string; role: Role };
  organizationName: string;
  navItems: NavItem[];
  children: ReactNode;
}) {
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen bg-ink-100">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-ink-800/60 bg-ink-900 lg:flex">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <div className="flex size-8 items-center justify-center rounded-lg bg-brand-500 text-sm font-black text-white">
            勤
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-white">KintaiCloud</p>
            <p className="truncate text-[11px] text-ink-400">{organizationName}</p>
          </div>
        </div>

        <nav aria-label="メインナビゲーション" className="flex-1 space-y-0.5 px-3 py-2">
          {navItems.map((item) => {
            const active =
              pathname === item.href ||
              (item.href !== '/dashboard' && pathname.startsWith(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={clsx(
                  'focus-ring flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  active
                    ? 'bg-brand-600 text-white'
                    : 'text-ink-300 hover:bg-ink-800 hover:text-white',
                )}
              >
                <span className="shrink-0 opacity-90">{item.icon}</span>
                <span className="flex-1 truncate">{item.label}</span>
                {item.badge ? (
                  <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white tabular">
                    {item.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-ink-800 px-4 py-3.5">
          <p className="truncate text-sm font-semibold text-white">{user.name}</p>
          <p className="truncate text-[11px] text-ink-400">{ROLE_LABELS[user.role]}</p>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-ink-200 bg-white/95 px-4 py-3 backdrop-blur lg:px-8">
          <nav
            aria-label="モバイルナビゲーション"
            className="flex min-w-0 gap-1 overflow-x-auto lg:hidden"
          >
            {navItems.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={clsx(
                    'rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap',
                    active ? 'bg-brand-600 text-white' : 'text-ink-600 hover:bg-ink-100',
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="hidden lg:block" />

          <div className="flex shrink-0 items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold whitespace-nowrap text-ink-800">
                {user.name}
              </p>
              <p className="text-[11px] whitespace-nowrap text-ink-500">{user.email}</p>
            </div>
            <div className="flex size-8 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
              {user.name.slice(0, 1)}
            </div>
            <form action="/api/auth/logout" method="post">
              <button
                type="submit"
                className="focus-ring rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-ink-600 hover:bg-ink-100"
              >
                ログアウト
              </button>
            </form>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 lg:px-8">
          <div className="mx-auto max-w-7xl space-y-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
