'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getDatabase } from '@/server/db/client';
import {
  approveCorrectionRequest,
  rejectCorrectionRequest,
} from '@/server/services/correctionService';
import {
  approveLeaveRequest,
  rejectLeaveRequest,
} from '@/server/services/leaveService';
import { AppError } from '@/server/services/errors';
import { requireSession, toActor } from '@/lib/session';

/** 申請の承認・却下を処理する */
export async function decideAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  const actor = toActor(session);
  const db = getDatabase();

  const kind = String(formData.get('kind') ?? '');
  const decision = String(formData.get('decision') ?? '');
  const requestId = String(formData.get('requestId') ?? '');
  const comment = String(formData.get('comment') ?? '').trim() || undefined;

  try {
    if (kind === 'correction') {
      if (decision === 'approve') {
        await approveCorrectionRequest(db, { actor, requestId, comment });
      } else {
        await rejectCorrectionRequest(db, { actor, requestId, comment });
      }
    } else {
      if (decision === 'approve') {
        await approveLeaveRequest(db, { actor, requestId, comment });
      } else {
        await rejectLeaveRequest(db, { actor, requestId, comment });
      }
    }
  } catch (error) {
    if (error instanceof AppError) {
      redirect(`/approvals?error=${encodeURIComponent(error.message)}`);
    }
    throw error;
  }

  revalidatePath('/approvals');
  revalidatePath('/attendance');
  revalidatePath('/dashboard');
  redirect(
    `/approvals?done=${encodeURIComponent(decision === 'approve' ? '申請を承認しました' : '申請を却下しました')}`,
  );
}
