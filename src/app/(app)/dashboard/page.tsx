import Link from 'next/link';
import type { Metadata } from 'next';
import { getDatabase } from '@/server/db/client';
import {
  getDailyDetail,
  getMonthlyAttendance,
} from '@/server/services/attendanceService';
import { getLeaveBalance } from '@/server/services/leaveService';
import { listCorrectionRequests } from '@/server/services/correctionService';
import { listLeaveRequests } from '@/server/services/leaveService';
import { requireSession, toActor } from '@/lib/session';
import { toLocalIso } from '@/domain/shared/time';
import { DEFAULT_OVERTIME_LIMITS } from '@/domain/overtime/agreement36';
import { PunchPanel } from '@/components/PunchPanel';
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  ProgressBar,
  StatCard,
  Table,
  Td,
  Th,
  buttonClass,
} from '@/components/ui';
import { IconWarning } from '@/components/icons';
import {
  DAY_TYPE_LABELS,
  REQUEST_STATUS_LABELS,
  durationOrDash,
  formatDuration,
  longDate,
  monthLabel,
  shortDate,
  timeOrDash,
} from '@/lib/format';

export const metadata: Metadata = { title: 'ダッシュボード' };
export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const session = await requireSession();
  const actor = toActor(session);
  const db = getDatabase();

  const now = toLocalIso(new Date());
  const today = now.slice(0, 10);
  const month = today.slice(0, 7);

  const [daily, monthly, balance, corrections, leaves] = await Promise.all([
    getDailyDetail(db, { actor, userId: session.id, workDate: today }),
    getMonthlyAttendance(db, { actor, userId: session.id, month }),
    getLeaveBalance(db, { actor, userId: session.id, asOf: today }),
    listCorrectionRequests(db, { actor }),
    listLeaveRequests(db, { actor }),
  ]);

  const overtimeLimit = DEFAULT_OVERTIME_LIMITS.monthlyPrincipleMinutes;
  const overtime = monthly.summary.legalOvertimeMinutes;
  const complianceTone =
    monthly.compliance.level === 'violation'
      ? 'danger'
      : monthly.compliance.level === 'warning'
        ? 'warning'
        : monthly.compliance.level === 'caution'
          ? 'warning'
          : 'success';

  // 打刻または休暇のある日だけを新しい順に表示する
  const recentDays = monthly.days
    .filter((day) => day.state !== 'not_started')
    .slice(-7)
    .reverse();

  // 承認権限があると他人の申請も返るため、自分の申請だけに絞る
  const myPending = [
    ...corrections
      .filter((r) => r.status === 'pending' && r.userId === session.id)
      .map((r) => ({
        id: r.id,
        kind: '打刻修正',
        detail: `${shortDate(r.workDate)} ${r.requestedClockIn ?? '—'}〜${r.requestedClockOut ?? '—'}`,
        status: r.status,
      })),
    ...leaves
      .filter((r) => r.status === 'pending' && r.userId === session.id)
      .map((r) => ({
        id: r.id,
        kind: '休暇申請',
        detail: `${shortDate(r.startDate)}〜${shortDate(r.endDate)} ${r.days}日`,
        status: r.status,
      })),
  ];

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink-900">
            {greeting(Number(now.slice(11, 13)))}、{session.name} さん
          </h1>
          <p className="mt-1 text-sm text-ink-500">{longDate(today)} の勤務状況</p>
        </div>
        <Link href="/attendance" className={buttonClass('secondary')}>
          勤怠一覧を開く
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <PunchPanel
            state={daily.attendance.state}
            serverNow={now}
            todayLabel={longDate(today)}
          />

          <Card>
            <CardHeader title="本日の記録" />
            <dl className="divide-y divide-ink-100">
              {[
                ['出勤', timeOrDash(daily.attendance.clockInMinutes)],
                ['退勤', timeOrDash(daily.attendance.clockOutMinutes)],
                ['休憩', durationOrDash(daily.attendance.breakMinutes)],
                ['実労働', durationOrDash(daily.attendance.actualWorkMinutes)],
                ['残業', durationOrDash(daily.attendance.legalOvertimeMinutes)],
                ['深夜', durationOrDash(daily.attendance.nightWorkMinutes)],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between px-5 py-2.5 text-sm">
                  <dt className="text-ink-500">{label}</dt>
                  <dd className="tabular font-semibold text-ink-900">{value}</dd>
                </div>
              ))}
            </dl>
            {daily.attendance.warnings.length > 0 ? (
              <ul className="space-y-1.5 border-t border-ink-100 px-5 py-3">
                {daily.attendance.warnings.map((warning) => (
                  <li
                    key={warning.code}
                    className="flex items-start gap-2 text-xs text-amber-700"
                  >
                    <span className="mt-0.5 shrink-0">
                      <IconWarning size={14} />
                    </span>
                    <span>{warning.message}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard
              label="今月の実労働"
              value={formatDuration(monthly.summary.totalWorkMinutes)}
              hint={`出勤 ${monthly.summary.workingDays} 日`}
            />
            <StatCard
              label="時間外労働"
              value={formatDuration(overtime)}
              tone={overtime > overtimeLimit ? 'danger' : 'neutral'}
              hint={`上限まで ${formatDuration(Math.max(0, overtimeLimit - overtime))}`}
            />
            <StatCard
              label="深夜労働"
              value={formatDuration(monthly.summary.nightWorkMinutes)}
              hint="22:00〜05:00"
            />
            <StatCard
              label="有給残"
              value={balance.remainingDays}
              unit="日"
              tone={balance.mandatoryShortfallDays > 0 ? 'warning' : 'neutral'}
              hint={
                balance.mandatoryShortfallDays > 0
                  ? `年 5 日義務まで ${balance.mandatoryShortfallDays} 日`
                  : '取得義務は達成済み'
              }
            />
          </div>

          <Card>
            <CardHeader
              title="36 協定 コンプライアンス"
              description={`${monthLabel(month)}の時間外労働の状況`}
              action={
                <Badge
                  tone={complianceTone}
                  className="uppercase"
                >
                  {
                    {
                      ok: '正常',
                      caution: '注意',
                      warning: '警告',
                      violation: '上限超過',
                    }[monthly.compliance.level]
                  }
                </Badge>
              }
            />
            <div className="space-y-4 px-5 py-4">
              <div>
                <div className="mb-1.5 flex items-baseline justify-between text-xs">
                  <span className="font-semibold text-ink-700">月間の時間外労働</span>
                  <span className="tabular text-ink-500">
                    {formatDuration(overtime)} / {formatDuration(overtimeLimit)}
                    （原則上限）
                  </span>
                </div>
                <ProgressBar
                  value={overtime}
                  max={overtimeLimit}
                  tone={
                    monthly.compliance.level === 'violation'
                      ? 'danger'
                      : monthly.compliance.level === 'ok'
                        ? 'brand'
                        : 'warning'
                  }
                />
              </div>

              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                {[
                  ['所定内', formatDuration(monthly.summary.scheduledInsideMinutes)],
                  ['法定内残業', formatDuration(monthly.summary.statutoryOvertimeMinutes)],
                  ['休日労働', formatDuration(monthly.summary.holidayWorkMinutes)],
                  [
                    '月末着地見込み',
                    formatDuration(monthly.projection.projectedOvertimeMinutes),
                  ],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg bg-ink-50 px-3 py-2">
                    <p className="text-xs text-ink-500">{label}</p>
                    <p className="tabular mt-0.5 font-semibold text-ink-900">{value}</p>
                  </div>
                ))}
              </div>

              {monthly.compliance.violations.length > 0 ? (
                <ul className="space-y-1.5">
                  {monthly.compliance.violations.map((violation) => (
                    <li
                      key={violation.code}
                      className={`flex items-start gap-2 rounded-lg px-3 py-2 text-xs ${
                        violation.level === 'violation'
                          ? 'bg-rose-50 text-rose-700'
                          : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      <span className="mt-0.5 shrink-0">
                        <IconWarning size={14} />
                      </span>
                      <span>{violation.message}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-ink-500">
                  現在、36 協定の上限に対する超過はありません。
                </p>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader
              title="直近の勤務実績"
              action={
                <Link
                  href="/attendance"
                  className="text-xs font-semibold text-brand-600 hover:underline"
                >
                  すべて見る
                </Link>
              }
            />
            {recentDays.length === 0 ? (
              <EmptyState message="今月の勤務実績はまだありません" />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>日付</Th>
                    <Th>区分</Th>
                    <Th align="right">出勤</Th>
                    <Th align="right">退勤</Th>
                    <Th align="right">休憩</Th>
                    <Th align="right">実労働</Th>
                    <Th align="right">残業</Th>
                  </tr>
                </thead>
                <tbody>
                  {recentDays.map((day) => (
                    <tr key={day.workDate} className="hover:bg-ink-50">
                      <Td className="font-medium">{shortDate(day.workDate)}</Td>
                      <Td>
                        <Badge
                          tone={
                            day.dayType === 'workday'
                              ? 'neutral'
                              : day.dayType === 'holiday'
                                ? 'info'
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
                      <Td
                        align="right"
                        className={day.legalOvertimeMinutes > 0 ? 'text-amber-700' : ''}
                      >
                        {durationOrDash(day.legalOvertimeMinutes)}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <Card>
            <CardHeader
              title="自分の申請"
              description="承認待ちの申請"
              action={
                <Link href="/requests" className={buttonClass('secondary', 'text-xs')}>
                  申請する
                </Link>
              }
            />
            {myPending.length === 0 ? (
              <EmptyState message="承認待ちの申請はありません" />
            ) : (
              <ul className="divide-y divide-ink-100">
                {myPending.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-5 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink-800">{item.kind}</p>
                      <p className="truncate text-xs text-ink-500">{item.detail}</p>
                    </div>
                    <Badge tone="warning">{REQUEST_STATUS_LABELS[item.status]}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

/** 時間帯に応じた挨拶 */
function greeting(hour: number): string {
  if (hour < 5) return 'お疲れさまです';
  if (hour < 11) return 'おはようございます';
  if (hour < 18) return 'こんにちは';
  return 'お疲れさまです';
}
