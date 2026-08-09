import { and, eq } from 'drizzle-orm';
import { AppShell, type NavItem } from '@/components/AppShell';
import {
  IconCalendar,
  IconChart,
  IconCheck,
  IconDocument,
  IconHome,
  IconSettings,
  IconUsers,
} from '@/components/icons';
import { requireSession } from '@/lib/session';
import { can } from '@/server/auth/rbac';
import { getDatabase } from '@/server/db/client';
import { correctionRequests, leaveRequests } from '@/server/db/schema';
import { getOrganizationName } from '@/server/services/authService';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const db = getDatabase();
  const organizationName = getOrganizationName(db, session.organizationId);

  const navItems: NavItem[] = [
    { href: '/dashboard', label: 'ダッシュボード', icon: <IconHome /> },
    { href: '/attendance', label: '勤怠一覧', icon: <IconCalendar /> },
    { href: '/requests', label: '申請', icon: <IconDocument /> },
  ];

  if (can(session.role, 'request:approve')) {
    const pendingCount =
      db
        .select()
        .from(correctionRequests)
        .where(
          and(
            eq(correctionRequests.organizationId, session.organizationId),
            eq(correctionRequests.status, 'pending'),
          ),
        )
        .all().length +
      db
        .select()
        .from(leaveRequests)
        .where(
          and(
            eq(leaveRequests.organizationId, session.organizationId),
            eq(leaveRequests.status, 'pending'),
          ),
        )
        .all().length;

    navItems.push({
      href: '/approvals',
      label: '承認',
      icon: <IconCheck />,
      badge: pendingCount || undefined,
    });
  }

  if (can(session.role, 'report:view_all')) {
    navItems.push({ href: '/reports', label: 'レポート', icon: <IconChart /> });
  }

  if (can(session.role, 'employee:manage')) {
    navItems.push({ href: '/employees', label: '従業員管理', icon: <IconUsers /> });
    navItems.push({ href: '/settings', label: '就業設定', icon: <IconSettings /> });
  }

  return (
    <AppShell
      user={{ name: session.name, email: session.email, role: session.role }}
      organizationName={organizationName}
      navItems={navItems}
    >
      {children}
    </AppShell>
  );
}
