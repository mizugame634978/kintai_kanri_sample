import type { Metadata } from 'next';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { getDatabase } from '@/server/db/client';
import { holidays, organizations, workSettings } from '@/server/db/schema';
import { updateWorkSettings } from '@/server/services/employeeService';
import { AppError } from '@/server/services/errors';
import { requirePermission, toActor } from '@/lib/session';
import { loadWorkRules } from '@/server/services/context';
import { formatDuration, longDate } from '@/lib/format';
import {
  Alert,
  Badge,
  Card,
  CardHeader,
  Field,
  PageHeader,
  Table,
  Td,
  Th,
  buttonClass,
  inputClass,
} from '@/components/ui';

export const metadata: Metadata = { title: '就業設定' };
export const dynamic = 'force-dynamic';

const WEEKDAY_LABELS = ['日', '月', '火', '水', '木', '金', '土'];

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; done?: string }>;
}) {
  const params = await searchParams;
  const session = await requirePermission('settings:manage');
  const db = getDatabase();

  const organization = db
    .select()
    .from(organizations)
    .where(eq(organizations.id, session.organizationId))
    .get();

  const settings = db
    .select()
    .from(workSettings)
    .where(eq(workSettings.organizationId, session.organizationId))
    .get();

  const rules = loadWorkRules(db, session.organizationId);

  const companyHolidays = db
    .select()
    .from(holidays)
    .where(eq(holidays.organizationId, session.organizationId))
    .all()
    .sort((a, b) => a.date.localeCompare(b.date));

  async function save(formData: FormData) {
    'use server';
    const current = await requirePermission('settings:manage');
    try {
      await updateWorkSettings(getDatabase(), {
        actor: toActor(current),
        scheduledWorkMinutes: Number(formData.get('scheduledWorkMinutes') ?? 480),
        scheduledStartTime: String(formData.get('scheduledStartTime') ?? '09:00'),
        scheduledEndTime: String(formData.get('scheduledEndTime') ?? '18:00'),
        roundingUnitMinutes: Number(formData.get('roundingUnitMinutes') ?? 1),
        monthlyOvertimeLimitMinutes: Number(
          formData.get('monthlyOvertimeLimitHours') ?? 45,
        ) * 60,
        nightStartTime: String(formData.get('nightStartTime') ?? '22:00'),
        nightEndTime: String(formData.get('nightEndTime') ?? '05:00'),
      });
    } catch (error) {
      if (error instanceof AppError) {
        redirect(`/settings?error=${encodeURIComponent(error.message)}`);
      }
      throw error;
    }
    revalidatePath('/settings');
    revalidatePath('/attendance');
    redirect('/settings?done=' + encodeURIComponent('就業設定を保存しました'));
  }

  return (
    <>
      <PageHeader
        title="就業設定"
        description={`${organization?.name ?? ''} の就業規則を設定します。変更は以降の集計に反映されます。`}
      />

      {params.error ? <Alert tone="danger">{params.error}</Alert> : null}
      {params.done ? <Alert tone="success">{params.done}</Alert> : null}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)]">
        <Card>
          <CardHeader title="所定労働・打刻ルール" />
          <form action={save} className="space-y-5 px-5 py-5" data-testid="settings-form">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="所定労働時間（分）" htmlFor="scheduledWorkMinutes" required>
                <input
                  id="scheduledWorkMinutes"
                  name="scheduledWorkMinutes"
                  type="number"
                  min={60}
                  max={720}
                  step={15}
                  required
                  defaultValue={settings?.scheduledWorkMinutes ?? 480}
                  className={inputClass}
                />
              </Field>
              <Field label="所定始業時刻" htmlFor="scheduledStartTime" required>
                <input
                  id="scheduledStartTime"
                  name="scheduledStartTime"
                  type="time"
                  required
                  defaultValue={settings?.scheduledStartTime ?? '09:00'}
                  className={inputClass}
                />
              </Field>
              <Field label="所定終業時刻" htmlFor="scheduledEndTime" required>
                <input
                  id="scheduledEndTime"
                  name="scheduledEndTime"
                  type="time"
                  required
                  defaultValue={settings?.scheduledEndTime ?? '18:00'}
                  className={inputClass}
                />
              </Field>
            </div>

            <Field
              label="打刻の丸め単位"
              htmlFor="roundingUnitMinutes"
              hint="労働基準法に従い、出勤は早い側・退勤は遅い側に丸めます（切り捨てはしません）"
            >
              <select
                id="roundingUnitMinutes"
                name="roundingUnitMinutes"
                defaultValue={settings?.roundingUnitMinutes ?? 1}
                className={inputClass}
              >
                <option value={1}>1 分（丸めなし・推奨）</option>
                <option value={5}>5 分</option>
                <option value={10}>10 分</option>
                <option value={15}>15 分</option>
                <option value={30}>30 分</option>
              </select>
            </Field>

            <div className="grid gap-4 sm:grid-cols-3">
              <Field
                label="36 協定 月間上限（時間）"
                htmlFor="monthlyOvertimeLimitHours"
                hint="原則 45 時間"
              >
                <input
                  id="monthlyOvertimeLimitHours"
                  name="monthlyOvertimeLimitHours"
                  type="number"
                  min={1}
                  max={100}
                  defaultValue={(settings?.monthlyOvertimeLimitMinutes ?? 2700) / 60}
                  className={inputClass}
                />
              </Field>
              <Field label="深夜時間帯 開始" htmlFor="nightStartTime">
                <input
                  id="nightStartTime"
                  name="nightStartTime"
                  type="time"
                  defaultValue={settings?.nightStartTime ?? '22:00'}
                  className={inputClass}
                />
              </Field>
              <Field label="深夜時間帯 終了" htmlFor="nightEndTime">
                <input
                  id="nightEndTime"
                  name="nightEndTime"
                  type="time"
                  defaultValue={settings?.nightEndTime ?? '05:00'}
                  className={inputClass}
                />
              </Field>
            </div>

            <button type="submit" className={buttonClass('primary')} data-testid="save-settings">
              設定を保存する
            </button>
          </form>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="法定ルール（固定）" description="労働基準法に基づく基準値" />
            <dl className="divide-y divide-ink-100">
              {[
                ['法定労働時間（日）', formatDuration(rules.legalDailyWorkMinutes)],
                ['法定労働時間（週）', formatDuration(rules.legalWeeklyWorkMinutes)],
                ['休憩（6 時間超）', '45 分'],
                ['休憩（8 時間超）', '60 分'],
                ['36 協定 年間上限（原則）', '360 時間'],
                ['36 協定 年間上限（特別条項）', '720 時間'],
                ['単月上限（休日労働含む）', '100 時間未満'],
                ['複数月平均', '80 時間以内'],
                ['有給の時効', '2 年'],
                ['有給の取得義務', '年 5 日'],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3 px-5 py-2.5 text-sm">
                  <dt className="text-ink-500">{label}</dt>
                  <dd className="tabular font-semibold whitespace-nowrap text-ink-900">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card>
            <CardHeader title="所定労働日" />
            <div className="flex flex-wrap gap-2 px-5 py-4">
              {WEEKDAY_LABELS.map((label, index) => (
                <Badge key={label} tone={rules.workdays.includes(index) ? 'brand' : 'neutral'}>
                  {label}
                </Badge>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader title="会社休日・祝日" description="登録された休日は所定労働日から除外されます" />
        <Table>
          <thead>
            <tr>
              <Th>日付</Th>
              <Th>名称</Th>
            </tr>
          </thead>
          <tbody>
            {companyHolidays.map((holiday) => (
              <tr key={holiday.date} className="hover:bg-ink-50">
                <Td className="font-medium">{longDate(holiday.date)}</Td>
                <Td className="text-ink-600">{holiday.name}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
