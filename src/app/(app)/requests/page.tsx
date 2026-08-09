import type { Metadata } from 'next';
import { getDatabase } from '@/server/db/client';
import { listCorrectionRequests } from '@/server/services/correctionService';
import { getLeaveBalance, listLeaveRequests } from '@/server/services/leaveService';
import { requireSession, toActor } from '@/lib/session';
import { toLocalIso } from '@/domain/shared/time';
import { CorrectionRequestForm, LeaveRequestForm } from '@/components/RequestForms';
import { cancelCorrectionAction } from './actions';
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
  StatCard,
  Table,
  Td,
  Th,
  type BadgeTone,
} from '@/components/ui';
import {
  LEAVE_TYPE_LABELS,
  REQUEST_STATUS_LABELS,
  longDate,
  shortDate,
} from '@/lib/format';

export const metadata: Metadata = { title: '申請' };
export const dynamic = 'force-dynamic';

const STATUS_TONE: Record<string, BadgeTone> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
};

export default async function RequestsPage() {
  const session = await requireSession();
  const actor = toActor(session);
  const db = getDatabase();
  const today = toLocalIso(new Date()).slice(0, 10);

  const [corrections, leaves, balance] = await Promise.all([
    listCorrectionRequests(db, { actor }),
    listLeaveRequests(db, { actor }),
    getLeaveBalance(db, { actor, userId: session.id, asOf: today }),
  ]);

  const myCorrections = corrections.filter((r) => r.userId === session.id);
  const myLeaves = leaves.filter((r) => r.userId === session.id);

  return (
    <>
      <PageHeader
        title="申請"
        description="打刻の修正や休暇の申請を行います。承認されると勤怠に反映されます。"
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="有給残数" value={balance.remainingDays} unit="日" tone="brand" />
        <StatCard label="今年度の取得" value={balance.consumedDays} unit="日" />
        <StatCard
          label="取得義務の不足"
          value={balance.mandatoryShortfallDays}
          unit="日"
          tone={balance.mandatoryShortfallDays > 0 ? 'warning' : 'success'}
          hint="年 5 日の取得義務"
        />
        <StatCard
          label="次回付与"
          value={balance.nextGrant ? balance.nextGrant.days : '—'}
          unit={balance.nextGrant ? '日' : undefined}
          hint={balance.nextGrant ? longDate(balance.nextGrant.grantDate) : '予定なし'}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="打刻修正の申請"
            description="打刻漏れ・誤打刻を正しい時刻に修正します"
          />
          <CorrectionRequestForm defaultDate={today} />
        </Card>

        <Card>
          <CardHeader title="休暇の申請" description="有給休暇・特別休暇などを申請します" />
          <LeaveRequestForm defaultDate={today} remainingDays={balance.remainingDays} />
        </Card>
      </div>

      <Card>
        <CardHeader title="打刻修正の申請履歴" />
        {myCorrections.length === 0 ? (
          <EmptyState message="打刻修正の申請はありません" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>対象日</Th>
                <Th align="right">出勤</Th>
                <Th align="right">退勤</Th>
                <Th align="right">休憩</Th>
                <Th>理由</Th>
                <Th>状態</Th>
                <Th>承認者</Th>
                <Th />
              </tr>
            </thead>
            <tbody data-testid="correction-history">
              {myCorrections.map((request) => (
                <tr key={request.id} className="hover:bg-ink-50">
                  <Td className="font-medium">{shortDate(request.workDate)}</Td>
                  <Td align="right">{request.requestedClockIn ?? '—'}</Td>
                  <Td align="right">{request.requestedClockOut ?? '—'}</Td>
                  <Td align="right">{request.requestedBreakMinutes ?? 0} 分</Td>
                  <Td className="max-w-64 truncate whitespace-normal text-ink-600">
                    {request.reason}
                  </Td>
                  <Td>
                    <Badge tone={STATUS_TONE[request.status] ?? 'neutral'}>
                      {REQUEST_STATUS_LABELS[request.status]}
                    </Badge>
                  </Td>
                  <Td className="text-ink-600">{request.approverName ?? '—'}</Td>
                  <Td>
                    {request.status === 'pending' ? (
                      <form action={cancelCorrectionAction}>
                        <input type="hidden" name="requestId" value={request.id} />
                        <button
                          type="submit"
                          className="focus-ring rounded-md px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                        >
                          取り下げ
                        </button>
                      </form>
                    ) : (
                      <span className="text-ink-300">—</span>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card>
        <CardHeader title="休暇の申請履歴" />
        {myLeaves.length === 0 ? (
          <EmptyState message="休暇の申請はありません" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>種別</Th>
                <Th>期間</Th>
                <Th align="right">日数</Th>
                <Th>理由</Th>
                <Th>状態</Th>
                <Th>承認コメント</Th>
              </tr>
            </thead>
            <tbody data-testid="leave-history">
              {myLeaves.map((request) => (
                <tr key={request.id} className="hover:bg-ink-50">
                  <Td className="font-medium">
                    {LEAVE_TYPE_LABELS[request.leaveType] ?? request.leaveType}
                  </Td>
                  <Td>
                    {shortDate(request.startDate)} 〜 {shortDate(request.endDate)}
                  </Td>
                  <Td align="right">{request.days}</Td>
                  <Td className="max-w-64 truncate whitespace-normal text-ink-600">
                    {request.reason}
                  </Td>
                  <Td>
                    <Badge tone={STATUS_TONE[request.status] ?? 'neutral'}>
                      {REQUEST_STATUS_LABELS[request.status]}
                    </Badge>
                  </Td>
                  <Td className="text-ink-600">{request.decisionComment ?? '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
