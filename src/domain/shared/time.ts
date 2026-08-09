/**
 * 勤怠計算の時刻ユーティリティ。
 *
 * 深夜勤務で日をまたぐケースを正しく扱うため、時刻は「勤務日の 00:00 を起点とした
 * 経過分（minutes of day）」で表現する。翌日 1:00 は 1500、前日 23:00 は -60 になる。
 */

const HHMM_PATTERN = /^(\d{2}):(\d{2})$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;

export const MINUTES_PER_DAY = 1440;

/** "HH:mm" を 0 時からの経過分に変換する。24 時以降の表記も許容する。 */
export function parseHHmm(value: string): number {
  const matched = HHMM_PATTERN.exec(value);
  if (!matched) {
    throw new Error(`時刻の形式が不正です: ${value}`);
  }
  const hours = Number(matched[1]);
  const minutes = Number(matched[2]);
  if (minutes > 59) {
    throw new Error(`時刻の形式が不正です: ${value}`);
  }
  return hours * 60 + minutes;
}

/** 経過分を "HH:mm" に変換する。1440 分以上は 24 時以降の表記になる。 */
export function formatMinutesOfDay(minutes: number): string {
  const normalized = Math.round(minutes);
  const hours = Math.floor(normalized / 60);
  const mins = normalized - hours * 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

/** 分を "h:mm" の稼働時間表記に変換する。負の値は 0 とみなす。 */
export function formatDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safe / 60);
  const mins = safe - hours * 60;
  return `${hours}:${String(mins).padStart(2, '0')}`;
}

/** 分を "8.5h" のような小数表記に変換する（レポート用）。 */
export function formatHours(minutes: number): string {
  const safe = Math.max(0, minutes);
  return (Math.round((safe / 60) * 100) / 100).toFixed(2);
}

/** ISO 形式のローカル日時を、勤務日 00:00 起点の経過分に変換する。 */
export function toMinutesOfDay(workDate: string, isoDateTime: string): number {
  const [datePart, timePart = '00:00:00'] = isoDateTime.split('T');
  if (!datePart) {
    throw new Error(`日時の形式が不正です: ${isoDateTime}`);
  }
  const dayDiff = diffDays(workDate, datePart);
  const [h = '0', m = '0'] = timePart.split(':');
  return dayDiff * MINUTES_PER_DAY + Number(h) * 60 + Number(m);
}

/** 2 つの区間 [start, end) の重なりの長さ（分）を返す。 */
export function intersectMinutes(a: [number, number], b: [number, number]): number {
  return Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));
}

/** 重なりのある区間群をマージして合計の長さを返す。 */
export function mergeIntervals(intervals: Array<[number, number]>): Array<[number, number]> {
  const valid = intervals
    .filter(([s, e]) => e > s)
    .sort((x, y) => x[0] - y[0]);

  const merged: Array<[number, number]> = [];
  for (const [start, end] of valid) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
}

export function totalMinutes(intervals: Array<[number, number]>): number {
  return intervals.reduce((sum, [s, e]) => sum + Math.max(0, e - s), 0);
}

function parseDate(date: string): { year: number; month: number; day: number } {
  const matched = DATE_PATTERN.exec(date);
  if (!matched) {
    throw new Error(`日付の形式が不正です: ${date}`);
  }
  return {
    year: Number(matched[1]),
    month: Number(matched[2]),
    day: Number(matched[3]),
  };
}

function toUtc(date: string): number {
  const { year, month, day } = parseDate(date);
  return Date.UTC(year, month - 1, day);
}

function fromUtc(timestamp: number): string {
  const d = new Date(timestamp);
  return [
    String(d.getUTCFullYear()).padStart(4, '0'),
    String(d.getUTCMonth() + 1).padStart(2, '0'),
    String(d.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

/** 日付を加算する（負数で減算）。 */
export function addDays(date: string, days: number): string {
  return fromUtc(toUtc(date) + days * 86_400_000);
}

/** to - from の日数差。 */
export function diffDays(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
}

/** 月を加算する。月末日は加算先の月末に丸められる。 */
export function addMonths(date: string, months: number): string {
  const { year, month, day } = parseDate(date);
  const totalMonth = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(totalMonth / 12);
  const targetMonth = totalMonth - targetYear * 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return fromUtc(Date.UTC(targetYear, targetMonth, Math.min(day, lastDay)));
}

/** from から to まで（両端含む）の日付を列挙する。 */
export function eachDateInRange(from: string, to: string): string[] {
  const dates: string[] = [];
  const count = diffDays(from, to);
  for (let i = 0; i <= count; i += 1) {
    dates.push(addDays(from, i));
  }
  return dates;
}

/** "YYYY-MM" から月初・月末の日付を返す。 */
export function monthRange(month: string): { start: string; end: string } {
  const matched = MONTH_PATTERN.exec(month);
  if (!matched) {
    throw new Error(`年月の形式が不正です: ${month}`);
  }
  const year = Number(matched[1]);
  const m = Number(matched[2]);
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return {
    start: `${matched[1]}-${matched[2]}-01`,
    end: `${matched[1]}-${matched[2]}-${String(lastDay).padStart(2, '0')}`,
  };
}

/** 日付が指定の年月に属するかを判定する。 */
export function isSameMonth(date: string, month: string): boolean {
  return date.slice(0, 7) === month;
}

/** 日付の曜日（0=日曜）を返す。 */
export function dayOfWeek(date: string): number {
  return new Date(toUtc(date)).getUTCDay();
}

const WEEKDAY_LABELS = ['日', '月', '火', '水', '木', '金', '土'] as const;

export function weekdayLabel(date: string): string {
  return WEEKDAY_LABELS[dayOfWeek(date)] ?? '';
}

/** "YYYY-MM" を 1 ヶ月加減算する。 */
export function shiftMonth(month: string, delta: number): string {
  const { start } = monthRange(month);
  return addMonths(start, delta).slice(0, 7);
}

/** 現在時刻をローカルタイムゾーンの ISO 文字列（秒精度）で返す。 */
export function toLocalIso(date: Date, timeZone = 'Asia/Tokyo'): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '00';

  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}:${get('second')}`;
}

/** ローカル ISO 文字列から日付部分を取り出す。 */
export function dateOf(isoDateTime: string): string {
  return isoDateTime.slice(0, 10);
}

/** ローカル ISO 文字列から HH:mm を取り出す。 */
export function timeOf(isoDateTime: string): string {
  return isoDateTime.slice(11, 16);
}
