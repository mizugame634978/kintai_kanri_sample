'use server';

import { revalidatePath } from 'next/cache';
import { getDatabase } from '@/server/db/client';
import {
  cancelCorrectionRequest,
  createCorrectionRequest,
} from '@/server/services/correctionService';
import { createLeaveRequest } from '@/server/services/leaveService';
import { AppError } from '@/server/services/errors';
import { requireSession, toActor } from '@/lib/session';
import type { LeaveType } from '@/server/services/leaveService';

export interface FormState {
  ok: boolean;
  message: string;
}

function fail(error: unknown): FormState {
  if (error instanceof AppError) return { ok: false, message: error.message };
  throw error;
}

/** 打刻修正申請を登録する */
export async function submitCorrectionAction(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState> {
  const session = await requireSession();

  try {
    await createCorrectionRequest(getDatabase(), {
      actor: toActor(session),
      workDate: String(formData.get('workDate') ?? ''),
      requestedClockIn: emptyToNull(formData.get('clockIn')),
      requestedClockOut: emptyToNull(formData.get('clockOut')),
      requestedBreakMinutes: Number(formData.get('breakMinutes') ?? 0),
      reason: String(formData.get('reason') ?? ''),
    });
  } catch (error) {
    return fail(error);
  }

  revalidatePath('/requests');
  revalidatePath('/approvals');
  return { ok: true, message: '打刻修正を申請しました。承認をお待ちください。' };
}

/** 休暇申請を登録する */
export async function submitLeaveAction(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState> {
  const session = await requireSession();

  try {
    await createLeaveRequest(getDatabase(), {
      actor: toActor(session),
      leaveType: String(formData.get('leaveType') ?? 'paid') as LeaveType,
      startDate: String(formData.get('startDate') ?? ''),
      endDate: String(formData.get('endDate') ?? ''),
      reason: String(formData.get('reason') ?? ''),
    });
  } catch (error) {
    return fail(error);
  }

  revalidatePath('/requests');
  revalidatePath('/approvals');
  return { ok: true, message: '休暇を申請しました。承認をお待ちください。' };
}

/** 自分の打刻修正申請を取り下げる */
export async function cancelCorrectionAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  await cancelCorrectionRequest(getDatabase(), {
    actor: toActor(session),
    requestId: String(formData.get('requestId') ?? ''),
  });
  revalidatePath('/requests');
  revalidatePath('/approvals');
}

function emptyToNull(value: FormDataEntryValue | null): string | null {
  const text = String(value ?? '').trim();
  return text.length === 0 ? null : text;
}
