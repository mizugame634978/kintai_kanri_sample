import { NextResponse } from 'next/server';
import { getDatabase } from '@/server/db/client';
import {
  getMonthlyAttendance,
  getTeamMonthlySummaries,
} from '@/server/services/attendanceService';
import { getSession, toActor } from '@/lib/session';
import { can } from '@/server/auth/rbac';
import { AppError } from '@/server/services/errors';
import { formatHours, monthRange } from '@/domain/shared/time';
import { DAY_TYPE_LABELS, formatMinutesOfDay } from '@/lib/format';

/** 勤怠データを CSV で出力する（Excel 互換のため BOM 付き UTF-8） */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ message: '認証が必要です' }, { status: 401 });
  }

  const url = new URL(request.url);
  const month = url.searchParams.get('month') ?? '';
  const userId = url.searchParams.get('userId');
  const departmentId = url.searchParams.get('departmentId') ?? undefined;

  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ message: '年月の指定が不正です' }, { status: 400 });
  }

  const db = getDatabase();
  const actor = toActor(session);

  try {
    // userId 指定なし かつ 全社閲覧権限あり -> 従業員別サマリ
    if (!userId && can(session.role, 'report:view_all')) {
      const rows = await getTeamMonthlySummaries(db, { actor, month, departmentId });
      const csv = toCsv(
        [
          '社員番号', '氏名', '出勤日数', '休日出勤日数', '有給取得日数',
          '総労働時間', '所定内労働', '法定内残業', '時間外労働', '深夜労働',
          '休日労働', '遅刻回数', '早退回数', '36協定判定',
        ],
        rows.map((row) => [
          row.user.employeeCode,
          row.user.name,
          row.summary.workingDays,
          row.summary.holidayWorkDays,
          row.summary.paidLeaveDays,
          formatHours(row.summary.totalWorkMinutes),
          formatHours(row.summary.scheduledInsideMinutes),
          formatHours(row.summary.statutoryOvertimeMinutes),
          formatHours(row.summary.legalOvertimeMinutes),
          formatHours(row.summary.nightWorkMinutes),
          formatHours(row.summary.holidayWorkMinutes),
          row.summary.lateCount,
          row.summary.earlyLeaveCount,
          row.compliance.level,
        ]),
      );
      return csvResponse(csv, `attendance_summary_${month}.csv`);
    }

    const monthly = await getMonthlyAttendance(db, {
      actor,
      userId: userId ?? session.id,
      month,
    });

    const csv = toCsv(
      [
        '日付', '勤務区分', '出勤時刻', '退勤時刻', '休憩時間',
        '実労働時間', '所定内労働', '法定内残業', '時間外労働', '深夜労働',
        '休日労働', '遅刻', '早退', '警告',
      ],
      monthly.days.map((day) => [
        day.workDate,
        DAY_TYPE_LABELS[day.dayType],
        day.clockInMinutes === null ? '' : formatMinutesOfDay(day.clockInMinutes),
        day.clockOutMinutes === null ? '' : formatMinutesOfDay(day.clockOutMinutes),
        formatHours(day.breakMinutes),
        formatHours(day.actualWorkMinutes),
        formatHours(day.scheduledInsideMinutes),
        formatHours(day.statutoryOvertimeMinutes),
        formatHours(day.legalOvertimeMinutes),
        formatHours(day.nightWorkMinutes),
        formatHours(day.holidayWorkMinutes),
        formatHours(day.lateMinutes),
        formatHours(day.earlyLeaveMinutes),
        day.warnings.map((w) => w.message).join(' / '),
      ]),
      [
        `対象月,${month}（${monthRange(month).start} 〜 ${monthRange(month).end}）`,
        `従業員,${monthly.user.employeeCode} ${monthly.user.name}`,
        `出勤日数,${monthly.summary.workingDays}`,
        `総労働時間,${formatHours(monthly.summary.totalWorkMinutes)}`,
        `時間外労働,${formatHours(monthly.summary.legalOvertimeMinutes)}`,
        '',
      ],
    );

    return csvResponse(csv, `attendance_${monthly.user.employeeCode}_${month}.csv`);
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    throw error;
  }
}

function toCsv(
  header: string[],
  rows: Array<Array<string | number>>,
  preamble: string[] = [],
): string {
  const escape = (value: string | number) => {
    const text = String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [
    ...preamble,
    header.join(','),
    ...rows.map((row) => row.map(escape).join(',')),
  ].join('\r\n');
}

function csvResponse(csv: string, filename: string): NextResponse {
  return new NextResponse(`﻿${csv}`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
