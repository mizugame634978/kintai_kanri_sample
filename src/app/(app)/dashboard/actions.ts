'use server';

import { revalidatePath } from 'next/cache';
import { getDatabase } from '@/server/db/client';
import { punch, type PunchType } from '@/server/services/attendanceService';
import { AppError } from '@/server/services/errors';
import { requireSession, toActor } from '@/lib/session';
import { toLocalIso } from '@/domain/shared/time';

export interface PunchActionState {
  ok: boolean;
  message: string;
}

/** 打刻を実行するサーバーアクション */
export async function punchAction(
  _prev: PunchActionState | null,
  formData: FormData,
): Promise<PunchActionState> {
  const session = await requireSession();
  const type = String(formData.get('type') ?? '') as PunchType;

  const labels: Record<PunchType, string> = {
    clock_in: '出勤',
    clock_out: '退勤',
    break_start: '休憩開始',
    break_end: '休憩終了',
  };

  if (!labels[type]) {
    return { ok: false, message: '打刻種別が不正です' };
  }

  try {
    // 打刻時刻はサーバー側の時計を正とする（クライアント時刻の改ざんを防ぐ）
    const at = toLocalIso(new Date());
    await punch(getDatabase(), { actor: toActor(session), type, at });
    revalidatePath('/dashboard');
    revalidatePath('/attendance');
    return { ok: true, message: `${labels[type]}を記録しました（${at.slice(11, 16)}）` };
  } catch (error) {
    if (error instanceof AppError) {
      return { ok: false, message: error.message };
    }
    throw error;
  }
}
