import type { Metadata } from 'next';
import { getDatabase } from '@/server/db/client';
import { listCorrectionRequests } from '@/server/services/correctionService';
import { listLeaveRequests } from '@/server/services/leaveService';
import { requirePermission, toActor } from '@/lib/session';
import { decideAction } from './actions';
import {
  Alert,
  Badge,
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
  StatCard,
  buttonClass,
} from '@/components/ui';
import { LEAVE_TYPE_LABELS, longDate, shortDate } from '@/lib/format';

export const metadata: Metadata = { title: '承認' };
export const dynamic = 'force-dynamic';

export default async function ApprovalsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; done?: string }>;
}) {
  const params = await searchParams;
  const session = await requirePermission('request:approve');
  const actor = toActor(session);
  const db = getDatabase();

  const [corrections, leaves] = await Promise.all([
    listCorrectionRequests(db, { actor, status: 'pending' }),
    listLeaveRequests(db, { actor, status: 'pending' }),
  ]);

  const mine = (userId: string) => userId === session.id;

  return (
    <>
      <PageHeader
        title="承認"
        description="部下からの打刻修正・休暇申請を確認して承認します"
      />

      {params.error ? <Alert tone="danger">{params.error}</Alert> : null}
      {params.done ? <Alert tone="success">{params.done}</Alert> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard
          label="打刻修正の承認待ち"
          value={corrections.length}
          unit="件"
          tone={corrections.length > 0 ? 'warning' : 'success'}
        />
        <StatCard
          label="休暇申請の承認待ち"
          value={leaves.length}
          unit="件"
          tone={leaves.length > 0 ? 'warning' : 'success'}
        />
        <StatCard label="承認者" value={session.name} />
        <StatCard
          label="合計"
          value={corrections.length + leaves.length}
          unit="件"
          tone="brand"
        />
      </div>

      <Card>
        <CardHeader
          title="打刻修正の承認待ち"
          description="承認すると対象日の打刻が申請内容で置き換えられます"
        />
        {corrections.length === 0 ? (
          <EmptyState message="承認待ちの打刻修正はありません" />
        ) : (
          <ul className="divide-y divide-ink-100" data-testid="pending-corrections">
            {corrections.map((request) => (
              <li key={request.id} className="px-5 py-4" data-request-id={request.id}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-ink-900">
                        {request.userName}
                      </span>
                      <span className="text-xs text-ink-500">{request.employeeCode}</span>
                      <Badge tone="warning">承認待ち</Badge>
                      {mine(request.userId) ? (
                        <Badge tone="neutral">自分の申請</Badge>
                      ) : null}
                    </div>
                    <p className="mt-1.5 text-sm text-ink-700">
                      <span className="font-semibold">{longDate(request.workDate)}</span>
                      <span className="tabular ml-3">
                        {request.requestedClockIn ?? '—'} 〜{' '}
                        {request.requestedClockOut ?? '—'}
                      </span>
                      <span className="ml-3 text-ink-500">
                        休憩 {request.requestedBreakMinutes ?? 0} 分
                      </span>
                    </p>
                    <p className="mt-1 text-sm text-ink-600">理由: {request.reason}</p>
                  </div>

                  <form
                    action={decideAction}
                    className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-64"
                  >
                    <input type="hidden" name="kind" value="correction" />
                    <input type="hidden" name="requestId" value={request.id} />
                    <input
                      name="comment"
                      placeholder="コメント（任意）"
                      aria-label="承認コメント"
                      className="focus-ring w-full rounded-lg border border-ink-300 px-3 py-1.5 text-sm"
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        name="decision"
                        value="approve"
                        disabled={mine(request.userId)}
                        className={buttonClass('primary', 'flex-1')}
                        data-testid="approve-correction"
                      >
                        承認
                      </button>
                      <button
                        type="submit"
                        name="decision"
                        value="reject"
                        disabled={mine(request.userId)}
                        className={buttonClass('secondary', 'flex-1')}
                      >
                        却下
                      </button>
                    </div>
                    {mine(request.userId) ? (
                      <p className="text-xs text-ink-500">
                        自分の申請は承認できません
                      </p>
                    ) : null}
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader
          title="休暇申請の承認待ち"
          description="承認すると対象日が休暇として勤怠に反映されます"
        />
        {leaves.length === 0 ? (
          <EmptyState message="承認待ちの休暇申請はありません" />
        ) : (
          <ul className="divide-y divide-ink-100" data-testid="pending-leaves">
            {leaves.map((request) => (
              <li key={request.id} className="px-5 py-4" data-request-id={request.id}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-ink-900">
                        {request.userName}
                      </span>
                      <span className="text-xs text-ink-500">{request.employeeCode}</span>
                      <Badge tone="brand">
                        {LEAVE_TYPE_LABELS[request.leaveType] ?? request.leaveType}
                      </Badge>
                      {mine(request.userId) ? (
                        <Badge tone="neutral">自分の申請</Badge>
                      ) : null}
                    </div>
                    <p className="mt-1.5 text-sm text-ink-700">
                      <span className="font-semibold">
                        {shortDate(request.startDate)} 〜 {shortDate(request.endDate)}
                      </span>
                      <span className="ml-3 text-ink-500">{request.days} 日</span>
                    </p>
                    <p className="mt-1 text-sm text-ink-600">理由: {request.reason}</p>
                  </div>

                  <form
                    action={decideAction}
                    className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-64"
                  >
                    <input type="hidden" name="kind" value="leave" />
                    <input type="hidden" name="requestId" value={request.id} />
                    <input
                      name="comment"
                      placeholder="コメント（任意）"
                      aria-label="承認コメント"
                      className="focus-ring w-full rounded-lg border border-ink-300 px-3 py-1.5 text-sm"
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        name="decision"
                        value="approve"
                        disabled={mine(request.userId)}
                        className={buttonClass('primary', 'flex-1')}
                        data-testid="approve-leave"
                      >
                        承認
                      </button>
                      <button
                        type="submit"
                        name="decision"
                        value="reject"
                        disabled={mine(request.userId)}
                        className={buttonClass('secondary', 'flex-1')}
                      >
                        却下
                      </button>
                    </div>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
