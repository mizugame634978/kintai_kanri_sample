'use client';

import { useActionState, useEffect, useState } from 'react';
import clsx from 'clsx';
import { punchAction, type PunchActionState } from '@/app/(app)/dashboard/actions';
import type { AttendanceState } from '@/domain/attendance/types';
import { Alert, Badge, type BadgeTone } from '@/components/ui';
import { STATE_LABELS } from '@/lib/format';

const STATE_TONE: Record<AttendanceState, BadgeTone> = {
  not_started: 'neutral',
  working: 'success',
  on_break: 'warning',
  finished: 'brand',
  leave: 'info',
  absent: 'danger',
};

interface PunchButtonSpec {
  type: 'clock_in' | 'clock_out' | 'break_start' | 'break_end';
  label: string;
  variant: 'primary' | 'danger' | 'secondary';
}

const BUTTONS: PunchButtonSpec[] = [
  { type: 'clock_in', label: '出勤', variant: 'primary' },
  { type: 'clock_out', label: '退勤', variant: 'danger' },
  { type: 'break_start', label: '休憩開始', variant: 'secondary' },
  { type: 'break_end', label: '休憩終了', variant: 'secondary' },
];

/** 状態に応じて押せる打刻ボタンを決める */
function isEnabled(type: PunchButtonSpec['type'], state: AttendanceState): boolean {
  switch (state) {
    case 'not_started':
      return type === 'clock_in';
    case 'working':
      return type === 'clock_out' || type === 'break_start';
    case 'on_break':
      return type === 'break_end';
    default:
      return false;
  }
}

export function PunchPanel({
  state,
  serverNow,
  todayLabel,
}: {
  state: AttendanceState;
  serverNow: string;
  todayLabel: string;
}) {
  const [result, formAction, pending] = useActionState<PunchActionState | null, FormData>(
    punchAction,
    null,
  );
  const [now, setNow] = useState(serverNow.slice(11, 19));

  useEffect(() => {
    const tick = () => {
      const formatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Tokyo',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      });
      setNow(formatter.format(new Date()));
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-col gap-5 bg-ink-900 px-5 py-5 text-white sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-medium text-ink-400">{todayLabel}</p>
          <p
            data-testid="current-time"
            suppressHydrationWarning
            className="tabular mt-0.5 text-4xl font-bold tracking-tight"
          >
            {now}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-ink-400">現在の状態</span>
          <Badge tone={STATE_TONE[state]} data-testid="attendance-state">
            <span data-testid="attendance-state-label">{STATE_LABELS[state]}</span>
          </Badge>
        </div>
      </div>

      <div className="px-5 py-5">
        <form action={formAction} className="grid grid-cols-2 gap-3 min-w-0">
          {BUTTONS.map((button) => {
            const enabled = isEnabled(button.type, state);
            return (
              <button
                key={button.type}
                type="submit"
                name="type"
                value={button.type}
                disabled={!enabled || pending}
                data-testid={`punch-${button.type}`}
                className={clsx(
                  'focus-ring rounded-xl px-4 py-4 text-base font-bold transition-colors disabled:cursor-not-allowed',
                  !enabled || pending
                    ? 'bg-ink-100 text-ink-400'
                    : button.variant === 'primary'
                      ? 'bg-brand-600 text-white hover:bg-brand-700'
                      : button.variant === 'danger'
                        ? 'bg-rose-600 text-white hover:bg-rose-700'
                        : 'bg-white text-ink-700 ring-1 ring-ink-300 ring-inset hover:bg-ink-50',
                )}
              >
                {button.label}
              </button>
            );
          })}
        </form>

        {result ? (
          <div className="mt-4" data-testid="punch-result">
            <Alert tone={result.ok ? 'success' : 'danger'}>{result.message}</Alert>
          </div>
        ) : null}

        <p className="mt-4 text-xs text-ink-500">
          打刻時刻はサーバーの時計（Asia/Tokyo）で記録されます。修正が必要な場合は
          「申請」から打刻修正を申請してください。
        </p>
      </div>
    </div>
  );
}
