import Link from 'next/link';
import type { Metadata } from 'next';
import clsx from 'clsx';
import { getDatabase } from '@/server/db/client';
import { getMonthlyAttendance } from '@/server/services/attendanceService';
import { requireSession, toActor } from '@/lib/session';
import { can } from '@/server/auth/rbac';
import { listEmployees } from '@/server/services/employeeService';
import { dayOfWeek, shiftMonth, toLocalIso } from '@/domain/shared/time';
import {
  Badge,
  Card,
  CardHeader,
  PageHeader,
  StatCard,
  Table,
  Td,
  Th,
  buttonClass,
} from '@/components/ui';
import { IconWarning } from '@/components/icons';
import {
  DAY_TYPE_LABELS,
  durationOrDash,
  formatDuration,
  monthLabel,
  shortDate,
  timeOrDash,
} from '@/lib/format';

export const metadata: Metadata = { title: '勤怠一覧' };
export const dynamic = 'force-dynamic';

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; userId?: string }>;
}) {
  const params = await searchParams;
  const session = await requireSession();
  const actor = toActor(session);
  const db = getDatabase();

  const today = toLocalIso(new Date()).slice(0, 10);
  const month = /^\d{4}-\d{2}$/.test(params.month ?? '')
    ? (params.month as string)
    : today.slice(0, 7);

  const canViewAll = can(session.role, 'report:view_all');
  const employees = canViewAll ? await listEmployees(db, { actor }) : [];
  const targetUserId =
    canViewAll && params.userId && employees.some((e) => e.id === params.userId)
      ? params.userId
      : session.id;

  const monthly = await getMonthlyAttendance(db, {
    actor,
    userId: targetUserId,
    month,
  });

  const queryFor = (nextMonth: string) => {
    const search = new URLSearchParams({ month: nextMonth });
    if (targetUserId !== session.id) search.set('userId', targetUserId);
    return `/attendance?${search.toString()}`;
  };

  return (
    <>
      <PageHeader
        title="勤怠一覧"
        description={`${monthly.user.name}（${monthly.user.employeeCode}）の ${monthLabel(month)} の勤怠`}
        action={
          <div className="flex items-center gap-2">
            <Link href={queryFor(shiftMonth(month, -1))} className={buttonClass('secondary')}>
              前月
            </Link>
            <span className="tabular min-w-24 text-center text-sm font-bold text-ink-800">
              {monthLabel(month)}
            </span>
            <Link href={queryFor(shiftMonth(month, 1))} className={buttonClass('secondary')}>
              翌月
            </Link>
            <a
              href={`/api/reports/export?month=${month}&userId=${targetUserId}`}
              className={buttonClass('primary')}
            >
              CSV 出力
            </a>
          </div>
        }
      />

      {canViewAll ? (
        <Card>
          <form method="get" className="flex flex-wrap items-end gap-3 px-5 py-4">
            <input type="hidden" name="month" value={month} />
            <div className="space-y-1.5">
              <label htmlFor="userId" className="block text-xs font-semibold text-ink-700">
                対象従業員
              </label>
              <select
                id="userId"
                name="userId"
                defaultValue={targetUserId}
                className="focus-ring rounded-lg border border-ink-300 bg-white px-3 py-2 text-sm"
              >
                {employees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.employeeCode} {employee.name}
                    {employee.departmentName ? `（${employee.departmentName}）` : ''}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className={buttonClass('secondary')}>
              表示
            </button>
          </form>
        </Card>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard
          label="出勤日数"
          value={monthly.summary.workingDays}
          unit="日"
        />
        <StatCard
          label="総労働時間"
          value={formatDuration(monthly.summary.totalWorkMinutes)}
        />
        <StatCard
          label="時間外労働"
          value={formatDuration(monthly.summary.legalOvertimeMinutes)}
          tone={monthly.compliance.level === 'ok' ? 'neutral' : 'warning'}
        />
        <StatCard
          label="深夜労働"
          value={formatDuration(monthly.summary.nightWorkMinutes)}
        />
        <StatCard
          label="休日労働"
          value={formatDuration(monthly.summary.holidayWorkMinutes)}
        />
        <StatCard
          label="有給取得"
          value={monthly.summary.paidLeaveDays}
          unit="日"
        />
      </div>

      <Card>
        <CardHeader
          title="日次明細"
          description="打刻から算出した実労働時間・割増対象時間"
          action={
            monthly.summary.daysWithWarnings.length > 0 ? (
              <Badge tone="warning">
                要確認 {monthly.summary.daysWithWarnings.length} 日
              </Badge>
            ) : (
              <Badge tone="success">警告なし</Badge>
            )
          }
        />
        <Table>
          <thead>
            <tr>
              <Th>日付</Th>
              <Th>区分</Th>
              <Th align="right">出勤</Th>
              <Th align="right">退勤</Th>
              <Th align="right">休憩</Th>
              <Th align="right">実労働</Th>
              <Th align="right">所定内</Th>
              <Th align="right">残業</Th>
              <Th align="right">深夜</Th>
              <Th align="right">遅刻/早退</Th>
              <Th>備考</Th>
            </tr>
          </thead>
          <tbody data-testid="attendance-rows">
            {monthly.days.map((day) => {
              const weekend = dayOfWeek(day.workDate) === 0 || dayOfWeek(day.workDate) === 6;
              const isToday = day.workDate === today;
              return (
                <tr
                  key={day.workDate}
                  data-date={day.workDate}
                  className={clsx(
                    'hover:bg-brand-50/40',
                    weekend && 'bg-ink-50/70',
                    isToday && 'ring-1 ring-brand-300 ring-inset',
                  )}
                >
                  <Td
                    className={clsx(
                      'font-medium',
                      dayOfWeek(day.workDate) === 0 && 'text-rose-600',
                      dayOfWeek(day.workDate) === 6 && 'text-sky-600',
                    )}
                  >
                    {shortDate(day.workDate)}
                  </Td>
                  <Td>
                    <Badge
                      tone={
                        day.dayType === 'workday'
                          ? 'neutral'
                          : day.dayType === 'holiday'
                            ? 'info'
                            : day.dayType === 'absence'
                              ? 'danger'
                              : 'success'
                      }
                    >
                      {DAY_TYPE_LABELS[day.dayType]}
                    </Badge>
                  </Td>
                  <Td align="right">{timeOrDash(day.clockInMinutes)}</Td>
                  <Td align="right">{timeOrDash(day.clockOutMinutes)}</Td>
                  <Td align="right">{durationOrDash(day.breakMinutes)}</Td>
                  <Td align="right" className="font-semibold">
                    {durationOrDash(day.actualWorkMinutes)}
                  </Td>
                  <Td align="right">{durationOrDash(day.scheduledInsideMinutes)}</Td>
                  <Td
                    align="right"
                    className={day.legalOvertimeMinutes > 0 ? 'text-amber-700' : ''}
                  >
                    {durationOrDash(day.legalOvertimeMinutes)}
                  </Td>
                  <Td
                    align="right"
                    className={day.nightWorkMinutes > 0 ? 'text-indigo-700' : ''}
                  >
                    {durationOrDash(day.nightWorkMinutes)}
                  </Td>
                  <Td align="right" className={day.lateMinutes + day.earlyLeaveMinutes > 0 ? 'text-rose-600' : ''}>
                    {day.lateMinutes + day.earlyLeaveMinutes === 0
                      ? '—'
                      : `${durationOrDash(day.lateMinutes)} / ${durationOrDash(day.earlyLeaveMinutes)}`}
                  </Td>
                  <Td>
                    {day.warnings.length > 0 ? (
                      <span className="inline-flex items-center gap-1 text-xs text-amber-700">
                        <IconWarning size={13} />
                        {day.warnings[0]?.message}
                      </span>
                    ) : (
                      <span className="text-ink-300">—</span>
                    )}
                  </Td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="bg-ink-50 font-semibold">
              <Td className="text-ink-700">合計</Td>
              <Td />
              <Td />
              <Td />
              <Td align="right">{formatDuration(monthly.summary.totalBreakMinutes)}</Td>
              <Td align="right">{formatDuration(monthly.summary.totalWorkMinutes)}</Td>
              <Td align="right">
                {formatDuration(monthly.summary.scheduledInsideMinutes)}
              </Td>
              <Td align="right">
                {formatDuration(monthly.summary.legalOvertimeMinutes)}
              </Td>
              <Td align="right">{formatDuration(monthly.summary.nightWorkMinutes)}</Td>
              <Td align="right">
                {formatDuration(
                  monthly.summary.lateMinutes + monthly.summary.earlyLeaveMinutes,
                )}
              </Td>
              <Td />
            </tr>
          </tfoot>
        </Table>
      </Card>
    </>
  );
}
