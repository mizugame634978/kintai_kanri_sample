import type { Metadata } from 'next';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getDatabase } from '@/server/db/client';
import {
  createEmployee,
  listDepartments,
  listEmployees,
  updateEmployee,
} from '@/server/services/employeeService';
import { getLeaveBalance, grantPaidLeave } from '@/server/services/leaveService';
import { AppError } from '@/server/services/errors';
import { requirePermission, toActor } from '@/lib/session';
import { ROLE_LABELS, type Role } from '@/server/auth/rbac';
import { toLocalIso } from '@/domain/shared/time';
import {
  Alert,
  Badge,
  Card,
  CardHeader,
  Field,
  PageHeader,
  StatCard,
  Table,
  Td,
  Th,
  buttonClass,
  inputClass,
} from '@/components/ui';
import { longDate } from '@/lib/format';

export const metadata: Metadata = { title: '従業員管理' };
export const dynamic = 'force-dynamic';

export default async function EmployeesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; done?: string }>;
}) {
  const params = await searchParams;
  const session = await requirePermission('employee:manage');
  const actor = toActor(session);
  const db = getDatabase();
  const today = toLocalIso(new Date()).slice(0, 10);

  const employees = await listEmployees(db, { actor, includeInactive: true });
  const departments = listDepartments(db, session.organizationId);

  const balances = await Promise.all(
    employees.map(async (employee) => ({
      id: employee.id,
      balance: await getLeaveBalance(db, { actor, userId: employee.id, asOf: today }),
    })),
  );
  const balanceById = new Map(balances.map((b) => [b.id, b.balance]));

  async function addEmployee(formData: FormData) {
    'use server';
    const current = await requirePermission('employee:manage');
    try {
      await createEmployee(getDatabase(), {
        actor: toActor(current),
        employeeCode: String(formData.get('employeeCode') ?? ''),
        name: String(formData.get('name') ?? ''),
        email: String(formData.get('email') ?? ''),
        password: String(formData.get('password') ?? ''),
        role: String(formData.get('role') ?? 'member') as Role,
        departmentId: String(formData.get('departmentId') ?? '') || null,
        hireDate: String(formData.get('hireDate') ?? ''),
      });
    } catch (error) {
      if (error instanceof AppError) {
        redirect(`/employees?error=${encodeURIComponent(error.message)}`);
      }
      throw error;
    }
    revalidatePath('/employees');
    redirect('/employees?done=' + encodeURIComponent('従業員を登録しました'));
  }

  async function toggleStatus(formData: FormData) {
    'use server';
    const current = await requirePermission('employee:manage');
    await updateEmployee(getDatabase(), {
      actor: toActor(current),
      userId: String(formData.get('userId') ?? ''),
      status: String(formData.get('status') ?? 'active') as 'active' | 'inactive',
    });
    revalidatePath('/employees');
  }

  async function grantLeave(formData: FormData) {
    'use server';
    const current = await requirePermission('leave:grant');
    try {
      await grantPaidLeave(getDatabase(), {
        actor: toActor(current),
        userId: String(formData.get('userId') ?? ''),
        grantDate: String(formData.get('grantDate') ?? ''),
        days: Number(formData.get('days') ?? 0),
        note: '管理者による付与',
      });
    } catch (error) {
      if (error instanceof AppError) {
        redirect(`/employees?error=${encodeURIComponent(error.message)}`);
      }
      throw error;
    }
    revalidatePath('/employees');
    redirect('/employees?done=' + encodeURIComponent('有給休暇を付与しました'));
  }

  const activeCount = employees.filter((e) => e.status === 'active').length;

  return (
    <>
      <PageHeader
        title="従業員管理"
        description="アカウントの発行・役割の変更・有給休暇の付与を行います"
      />

      {params.error ? <Alert tone="danger">{params.error}</Alert> : null}
      {params.done ? <Alert tone="success">{params.done}</Alert> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="在籍者数" value={activeCount} unit="名" />
        <StatCard label="登録アカウント" value={employees.length} unit="件" />
        <StatCard label="部署数" value={departments.length} unit="部署" />
        <StatCard
          label="年5日義務の未達"
          value={
            employees.filter(
              (e) =>
                e.status === 'active' &&
                (balanceById.get(e.id)?.mandatoryShortfallDays ?? 0) > 0,
            ).length
          }
          unit="名"
          tone="warning"
        />
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader title="従業員一覧" description="役割・在籍状態・有給残数" />
          <Table>
            <thead>
              <tr>
                <Th>社員番号</Th>
                <Th>氏名</Th>
                <Th>メールアドレス</Th>
                <Th>部署</Th>
                <Th>役割</Th>
                <Th>入社日</Th>
                <Th align="right">有給残</Th>
                <Th>状態</Th>
                <Th />
              </tr>
            </thead>
            <tbody data-testid="employee-rows">
              {employees.map((employee) => {
                const balance = balanceById.get(employee.id);
                return (
                  <tr key={employee.id} className="hover:bg-ink-50">
                    <Td className="font-mono text-xs text-ink-500">
                      {employee.employeeCode}
                    </Td>
                    <Td className="font-medium">{employee.name}</Td>
                    <Td className="text-ink-600">{employee.email}</Td>
                    <Td className="text-ink-600">{employee.departmentName ?? '—'}</Td>
                    <Td>
                      <Badge
                        tone={
                          employee.role === 'admin'
                            ? 'brand'
                            : employee.role === 'manager'
                              ? 'info'
                              : 'neutral'
                        }
                      >
                        {ROLE_LABELS[employee.role]}
                      </Badge>
                    </Td>
                    <Td className="tabular text-ink-600">{employee.hireDate}</Td>
                    <Td
                      align="right"
                      className={
                        (balance?.mandatoryShortfallDays ?? 0) > 0 ? 'text-amber-700' : ''
                      }
                    >
                      {balance?.remainingDays ?? 0} 日
                    </Td>
                    <Td>
                      <Badge tone={employee.status === 'active' ? 'success' : 'neutral'}>
                        {employee.status === 'active' ? '在籍' : '退職'}
                      </Badge>
                    </Td>
                    <Td>
                      <form action={toggleStatus}>
                        <input type="hidden" name="userId" value={employee.id} />
                        <input
                          type="hidden"
                          name="status"
                          value={employee.status === 'active' ? 'inactive' : 'active'}
                        />
                        <button
                          type="submit"
                          disabled={employee.id === session.id}
                          className="focus-ring rounded-md px-2 py-1 text-xs font-semibold text-ink-600 hover:bg-ink-100 disabled:text-ink-300"
                        >
                          {employee.status === 'active' ? '無効化' : '有効化'}
                        </button>
                      </form>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </Card>

        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="従業員を登録" description="ログインアカウントを発行します" />
            <form action={addEmployee} className="space-y-3.5 px-5 py-4">
              <div className="grid grid-cols-2 gap-3">
                <Field label="社員番号" htmlFor="employeeCode" required>
                  <input
                    id="employeeCode"
                    name="employeeCode"
                    required
                    placeholder="E0401"
                    className={inputClass}
                  />
                </Field>
                <Field label="氏名" htmlFor="name" required>
                  <input
                    id="name"
                    name="name"
                    required
                    placeholder="山田 花子"
                    className={inputClass}
                  />
                </Field>
              </div>

              <Field label="メールアドレス" htmlFor="newEmail" required>
                <input
                  id="newEmail"
                  name="email"
                  type="email"
                  required
                  placeholder="hanako@sampleworks.co.jp"
                  className={inputClass}
                />
              </Field>

              <Field label="初期パスワード" htmlFor="password" required hint="8 文字以上">
                <input
                  id="password"
                  name="password"
                  type="password"
                  required
                  minLength={8}
                  className={inputClass}
                />
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field label="部署" htmlFor="departmentId">
                  <select id="departmentId" name="departmentId" className={inputClass}>
                    <option value="">未所属</option>
                    {departments.map((department) => (
                      <option key={department.id} value={department.id}>
                        {department.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="役割" htmlFor="role" required>
                  <select id="role" name="role" defaultValue="member" className={inputClass}>
                    <option value="member">一般社員</option>
                    <option value="manager">承認者</option>
                    <option value="admin">管理者</option>
                  </select>
                </Field>
              </div>

              <Field label="入社日" htmlFor="hireDate" required>
                <input
                  id="hireDate"
                  name="hireDate"
                  type="date"
                  required
                  defaultValue={today}
                  className={inputClass}
                />
              </Field>

              <button type="submit" className={buttonClass('primary', 'w-full')}>
                従業員を登録する
              </button>
            </form>
          </Card>

          <Card>
            <CardHeader
              title="有給休暇の付与"
              description="法定の付与日数を従業員に割り当てます"
            />
            <form action={grantLeave} className="space-y-3.5 px-5 py-4">
              <Field label="対象従業員" htmlFor="grantUserId" required>
                <select id="grantUserId" name="userId" required className={inputClass}>
                  {employees
                    .filter((e) => e.status === 'active')
                    .map((employee) => (
                      <option key={employee.id} value={employee.id}>
                        {employee.employeeCode} {employee.name}
                      </option>
                    ))}
                </select>
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field label="付与日" htmlFor="grantDate" required>
                  <input
                    id="grantDate"
                    name="grantDate"
                    type="date"
                    required
                    defaultValue={today}
                    className={inputClass}
                  />
                </Field>
                <Field label="日数" htmlFor="days" required hint="時効は 2 年">
                  <input
                    id="days"
                    name="days"
                    type="number"
                    min={0.5}
                    step={0.5}
                    defaultValue={10}
                    required
                    className={inputClass}
                  />
                </Field>
              </div>

              <button type="submit" className={buttonClass('secondary', 'w-full')}>
                有給を付与する
              </button>
              <p className="text-xs text-ink-500">
                本日 {longDate(today)} 時点の残数は一覧に反映されます。
              </p>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}
