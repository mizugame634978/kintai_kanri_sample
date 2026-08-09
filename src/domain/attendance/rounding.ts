/**
 * 打刻の丸め処理。
 *
 * 労働基準法上、1 日単位の労働時間の切り捨ては認められないため、
 * 本システムでは常に「労働者に不利にならない方向」へ丸める。
 *   - 出勤: 切り捨て（早い側）
 *   - 退勤: 切り上げ（遅い側）
 *   - 休憩: 開始を切り上げ・終了を切り捨て（＝休憩を短く見積もる）
 */

function assertUnit(unit: number): void {
  if (!Number.isInteger(unit) || unit < 1) {
    throw new Error(`丸め単位が不正です: ${unit}`);
  }
}

/** 出勤打刻を丸め単位の早い側に丸める。 */
export function roundClockIn(minutes: number, unit: number): number {
  assertUnit(unit);
  if (unit === 1) return minutes;
  return Math.floor(minutes / unit) * unit;
}

/** 退勤打刻を丸め単位の遅い側に丸める。 */
export function roundClockOut(minutes: number, unit: number): number {
  assertUnit(unit);
  if (unit === 1) return minutes;
  return Math.ceil(minutes / unit) * unit;
}

/** 休憩区間を、労働時間が短くならない方向に丸める。 */
export function roundBreakSpan(
  start: number,
  end: number,
  unit: number,
): { start: number; end: number } {
  assertUnit(unit);
  if (unit === 1) return { start, end };
  const roundedStart = Math.ceil(start / unit) * unit;
  const roundedEnd = Math.floor(end / unit) * unit;
  return {
    start: roundedStart,
    end: Math.max(roundedStart, roundedEnd),
  };
}
