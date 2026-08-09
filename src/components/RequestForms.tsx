'use client';

import { useActionState } from 'react';
import {
  submitCorrectionAction,
  submitLeaveAction,
  type FormState,
} from '@/app/(app)/requests/actions';
import { Alert, Field, buttonClass, inputClass } from '@/components/ui';

export function CorrectionRequestForm({ defaultDate }: { defaultDate: string }) {
  const [state, action, pending] = useActionState<FormState | null, FormData>(
    submitCorrectionAction,
    null,
  );

  return (
    <form action={action} className="space-y-4 px-5 py-4" data-testid="correction-form">
      {state ? (
        <div data-testid="correction-result">
          <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
        </div>
      ) : null}

      <Field label="対象日" htmlFor="workDate" required>
        <input
          id="workDate"
          name="workDate"
          type="date"
          required
          defaultValue={defaultDate}
          className={inputClass}
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="出勤時刻" htmlFor="clockIn">
          <input
            id="clockIn"
            name="clockIn"
            type="time"
            defaultValue="09:00"
            className={inputClass}
          />
        </Field>
        <Field label="退勤時刻" htmlFor="clockOut">
          <input
            id="clockOut"
            name="clockOut"
            type="time"
            defaultValue="18:00"
            className={inputClass}
          />
        </Field>
      </div>

      <Field label="休憩時間（分）" htmlFor="breakMinutes">
        <input
          id="breakMinutes"
          name="breakMinutes"
          type="number"
          min={0}
          step={5}
          defaultValue={60}
          className={inputClass}
        />
      </Field>

      <Field label="申請理由" htmlFor="reason" required hint="承認者が判断できる具体的な理由を記載してください">
        <textarea
          id="reason"
          name="reason"
          required
          rows={3}
          placeholder="例）客先直行のため出勤打刻ができませんでした"
          className={inputClass}
        />
      </Field>

      <button
        type="submit"
        disabled={pending}
        className={buttonClass('primary', 'w-full')}
        data-testid="submit-correction"
      >
        {pending ? '送信中…' : '打刻修正を申請する'}
      </button>
    </form>
  );
}

export function LeaveRequestForm({
  defaultDate,
  remainingDays,
}: {
  defaultDate: string;
  remainingDays: number;
}) {
  const [state, action, pending] = useActionState<FormState | null, FormData>(
    submitLeaveAction,
    null,
  );

  return (
    <form action={action} className="space-y-4 px-5 py-4" data-testid="leave-form">
      {state ? (
        <div data-testid="leave-result">
          <Alert tone={state.ok ? 'success' : 'danger'}>{state.message}</Alert>
        </div>
      ) : null}

      <Field label="休暇種別" htmlFor="leaveType" required>
        <select id="leaveType" name="leaveType" className={inputClass} defaultValue="paid">
          <option value="paid">有給休暇</option>
          <option value="half_paid">半休（0.5 日）</option>
          <option value="special">特別休暇</option>
          <option value="sick">傷病休暇</option>
          <option value="compensatory">代休</option>
        </select>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="開始日" htmlFor="startDate" required>
          <input
            id="startDate"
            name="startDate"
            type="date"
            required
            defaultValue={defaultDate}
            className={inputClass}
          />
        </Field>
        <Field label="終了日" htmlFor="endDate" required>
          <input
            id="endDate"
            name="endDate"
            type="date"
            required
            defaultValue={defaultDate}
            className={inputClass}
          />
        </Field>
      </div>

      <Field
        label="申請理由"
        htmlFor="leaveReason"
        required
        hint={`有給残数 ${remainingDays} 日（土日・会社休日は消化されません）`}
      >
        <textarea
          id="leaveReason"
          name="reason"
          required
          rows={3}
          placeholder="例）私用のため"
          className={inputClass}
        />
      </Field>

      <button
        type="submit"
        disabled={pending}
        className={buttonClass('primary', 'w-full')}
        data-testid="submit-leave"
      >
        {pending ? '送信中…' : '休暇を申請する'}
      </button>
    </form>
  );
}
