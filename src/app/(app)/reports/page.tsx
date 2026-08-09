import Link from 'next/link';
import type { Metadata } from 'next';
import { getDatabase } from '@/server/db/client';
import { getTeamMonthlySummaries } from '@/server/services/attendanceService';
import { listDepartments } from '@/server/services/employeeService';
import { requirePermission, toActor } from '@/lib/session';
import { shiftMonth, toLocalIso } from '@/domain/shared/time';
import { DEFAULT_OVERTIME_LIMITS } from '@/domain/overtime/agreement36';
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
  ProgressBar,
  StatCard,
  Table,
  Td,
  Th,
  buttonClass,
  type BadgeTone,
} from '@/components/ui';
import { formatDuration, monthLabel } from '@/lib/format';

export const metadata: Metadata = { title: 'レポート' };
export const dynamic = 'force-dynamic';

const LEVEL_LABEL: Record<string, string> = {
  ok: '正常',
  caution: '注意',
  warning: '警告',
  violation: '上限超過',
};

const LEVEL_TONE: Record<string, BadgeTone> = {
  ok: 'success',
  caution: 'warning',
  warning: 'warning',
  violation: 'danger',
};

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; departmentId?: string }>;
}) {
  const params = await searchParams;
  const session = await requirePermission('report:view_all');
  const actor = toActor(session);
  const db = getDatabase();

  const month = /^\d{4}-\d{2}$/.test(params.month ?? '')
    ? (params.month as string)
    : toLocalIso(new Date()).slice(0, 7);

  const departments = listDepartments(db, session.organizationId);
  const departmentId =
    params.departmentId && departments.some((d) => d.id === params.departmentId)
      ? params.departmentId
      : undefined;

  const rows = await getTeamMonthlySummaries(db, { actor, month, departmentId });

  const limit = DEFAULT_OVERTIME_LIMITS.monthlyPrincipleMinutes;
  const totals = rows.reduce(
    (acc, row) => ({
      work: acc.work + row.summary.totalWorkMinutes,
      overtime: acc.overtime + row.summary.legalOvertimeMinutes,
      night: acc.night + row.summary.nightWorkMinutes,
      holiday: acc.holiday + row.summary.holidayWorkMinutes,
      leave: acc.leave + row.summary.paidLeaveDays,
    }),
    { work: 0, overtime: 0, night: 0, holiday: 0, leave: 0 },
  );

  const atRisk = rows.filter((row) => row.compliance.level !== 'ok');
  const violations = rows.filter((row) => row.compliance.level === 'violation');

  const monthQuery = (next: string) => {
    const search = new URLSearchParams({ month: next });
    if (departmentId) search.set('departmentId', departmentId);
    return `/reports?${search.toString()}`;
  };

  return (
    <>
      <PageHeader
        title="全社レポート"
        description={`${monthLabel(month)} の労働時間と 36 協定の遵守状況`}
        action={
          <div className="flex items-center gap-2">
            <Link href={monthQuery(shiftMonth(month, -1))} className={buttonClass('secondary')}>
              前月
            </Link>
            <span className="tabular min-w-24 text-center text-sm font-bold text-ink-800">
              {monthLabel(month)}
            </span>
            <Link href={monthQuery(shiftMonth(month, 1))} className={buttonClass('secondary')}>
              翌月
            </Link>
            <a
              href={`/api/reports/export?month=${month}${departmentId ? `&departmentId=${departmentId}` : ''}`}
              className={buttonClass('primary')}
            >
              CSV 出力
            </a>
          </div>
        }
      />

      <Card>
        <form method="get" className="flex flex-wrap items-end gap-3 px-5 py-4">
          <input type="hidden" name="month" value={month} />
          <div className="space-y-1.5">
            <label htmlFor="departmentId" className="block text-xs font-semibold text-ink-700">
              部署
            </label>
            <select
              id="departmentId"
              name="departmentId"
              defaultValue={departmentId ?? ''}
              className="focus-ring rounded-lg border border-ink-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">全部署</option>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className={buttonClass('secondary')}>
            絞り込む
          </button>
        </form>
      </Card>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard label="対象人数" value={rows.length} unit="名" />
        <StatCard label="総労働時間" value={formatDuration(totals.work)} />
        <StatCard
          label="総時間外労働"
          value={formatDuration(totals.overtime)}
          tone={totals.overtime > 0 ? 'warning' : 'neutral'}
        />
        <StatCard label="深夜労働" value={formatDuration(totals.night)} />
        <StatCard label="休日労働" value={formatDuration(totals.holiday)} />
        <StatCard
          label="36 協定 要注意"
          value={atRisk.length}
          unit="名"
          tone={violations.length > 0 ? 'danger' : atRisk.length > 0 ? 'warning' : 'success'}
          hint={violations.length > 0 ? `うち上限超過 ${violations.length} 名` : '超過なし'}
        />
      </div>

      {atRisk.length > 0 ? (
        <Card>
          <CardHeader
            title="36 協定 アラート"
            description="時間外労働が上限に近づいている、または超過している従業員"
          />
          <ul className="divide-y divide-ink-100">
            {atRisk.map((row) => (
              <li key={row.user.id} className="px-5 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="text-sm font-bold text-ink-900">{row.user.name}</span>
                    <span className="text-xs text-ink-500">{row.user.employeeCode}</span>
                    <Badge tone={LEVEL_TONE[row.compliance.level] ?? 'neutral'}>
                      {LEVEL_LABEL[row.compliance.level]}
                    </Badge>
                  </div>
                  <span className="tabular text-sm font-semibold text-ink-700">
                    {formatDuration(row.summary.legalOvertimeMinutes)} / {formatDuration(limit)}
                  </span>
                </div>
                <div className="mt-2">
                  <ProgressBar
                    value={row.summary.legalOvertimeMinutes}
                    max={limit}
                    tone={row.compliance.level === 'violation' ? 'danger' : 'warning'}
                  />
                </div>
                {row.compliance.violations.length > 0 ? (
                  <ul className="mt-2 space-y-0.5">
                    {row.compliance.violations.map((violation) => (
                      <li key={violation.code} className="text-xs text-ink-600">
                        ・{violation.message}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="従業員別 月次集計" description={`${monthLabel(month)}の実績`} />
        {rows.length === 0 ? (
          <EmptyState message="対象の従業員がいません" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>社員番号</Th>
                <Th>氏名</Th>
                <Th align="right">出勤</Th>
                <Th align="right">総労働</Th>
                <Th align="right">所定内</Th>
                <Th align="right">時間外</Th>
                <Th align="right">深夜</Th>
                <Th align="right">休日</Th>
                <Th align="right">有給</Th>
                <Th align="right">遅刻/早退</Th>
                <Th>36 協定</Th>
              </tr>
            </thead>
            <tbody data-testid="report-rows">
              {rows.map((row) => (
                <tr key={row.user.id} className="hover:bg-ink-50">
                  <Td className="font-mono text-xs text-ink-500">
                    {row.user.employeeCode}
                  </Td>
                  <Td className="font-medium">
                    <Link
                      href={`/attendance?month=${month}&userId=${row.user.id}`}
                      className="text-brand-600 hover:underline"
                    >
                      {row.user.name}
                    </Link>
                  </Td>
                  <Td align="right">{row.summary.workingDays}</Td>
                  <Td align="right" className="font-semibold">
                    {formatDuration(row.summary.totalWorkMinutes)}
                  </Td>
                  <Td align="right">
                    {formatDuration(row.summary.scheduledInsideMinutes)}
                  </Td>
                  <Td
                    align="right"
                    className={
                      row.summary.legalOvertimeMinutes > limit
                        ? 'font-bold text-rose-600'
                        : row.summary.legalOvertimeMinutes > 0
                          ? 'text-amber-700'
                          : ''
                    }
                  >
                    {formatDuration(row.summary.legalOvertimeMinutes)}
                  </Td>
                  <Td align="right">{formatDuration(row.summary.nightWorkMinutes)}</Td>
                  <Td align="right">{formatDuration(row.summary.holidayWorkMinutes)}</Td>
                  <Td align="right">{row.summary.paidLeaveDays}</Td>
                  <Td align="right">
                    {row.summary.lateCount} / {row.summary.earlyLeaveCount}
                  </Td>
                  <Td>
                    <Badge tone={LEVEL_TONE[row.compliance.level] ?? 'neutral'}>
                      {LEVEL_LABEL[row.compliance.level]}
                    </Badge>
                  </Td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-ink-50 font-semibold">
                <Td />
                <Td className="text-ink-700">合計</Td>
                <Td />
                <Td align="right">{formatDuration(totals.work)}</Td>
                <Td />
                <Td align="right">{formatDuration(totals.overtime)}</Td>
                <Td align="right">{formatDuration(totals.night)}</Td>
                <Td align="right">{formatDuration(totals.holiday)}</Td>
                <Td align="right">{totals.leave}</Td>
                <Td />
                <Td />
              </tr>
            </tfoot>
          </Table>
        )}
      </Card>
    </>
  );
}
