export type Role = 'admin' | 'manager' | 'member';

export type Permission =
  | 'attendance:punch'
  | 'attendance:view_own'
  | 'attendance:view_all'
  | 'request:create'
  | 'request:approve'
  | 'employee:manage'
  | 'settings:manage'
  | 'report:view_all'
  | 'leave:grant'
  | 'audit:view';

const PERMISSIONS: Record<Role, Permission[]> = {
  admin: [
    'attendance:punch',
    'attendance:view_own',
    'attendance:view_all',
    'request:create',
    'request:approve',
    'employee:manage',
    'settings:manage',
    'report:view_all',
    'leave:grant',
    'audit:view',
  ],
  manager: [
    'attendance:punch',
    'attendance:view_own',
    'attendance:view_all',
    'request:create',
    'request:approve',
    'report:view_all',
  ],
  member: ['attendance:punch', 'attendance:view_own', 'request:create'],
};

/** 役割が権限を持つかを判定する */
export function can(role: Role, permission: Permission): boolean {
  return PERMISSIONS[role].includes(permission);
}

export const ROLE_LABELS: Record<Role, string> = {
  admin: '管理者',
  manager: '承認者',
  member: '一般社員',
};
