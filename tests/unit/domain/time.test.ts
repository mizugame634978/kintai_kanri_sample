import { describe, expect, it } from 'vitest';
import {
  formatDuration,
  formatMinutesOfDay,
  intersectMinutes,
  parseHHmm,
  toMinutesOfDay,
  addDays,
  eachDateInRange,
  isSameMonth,
  monthRange,
} from '@/domain/shared/time';

describe('parseHHmm', () => {
  it('HH:mm を 0時からの経過分に変換する', () => {
    expect(parseHHmm('00:00')).toBe(0);
    expect(parseHHmm('09:00')).toBe(540);
    expect(parseHHmm('18:30')).toBe(1110);
    expect(parseHHmm('23:59')).toBe(1439);
  });

  it('24時を超える表記（深夜勤務）も扱える', () => {
    expect(parseHHmm('26:00')).toBe(1560);
  });

  it('不正な形式は例外を投げる', () => {
    expect(() => parseHHmm('9:00')).toThrow();
    expect(() => parseHHmm('09:60')).toThrow();
    expect(() => parseHHmm('あ')).toThrow();
  });
});

describe('formatMinutesOfDay', () => {
  it('経過分を HH:mm 表記にする', () => {
    expect(formatMinutesOfDay(0)).toBe('00:00');
    expect(formatMinutesOfDay(540)).toBe('09:00');
    expect(formatMinutesOfDay(1439)).toBe('23:59');
  });

  it('翌日にまたがる場合は 24 時以降の表記にする', () => {
    expect(formatMinutesOfDay(1560)).toBe('26:00');
  });
});

describe('formatDuration', () => {
  it('分を h:mm の稼働時間表記にする', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(90)).toBe('1:30');
    expect(formatDuration(510)).toBe('8:30');
    expect(formatDuration(6000)).toBe('100:00');
  });

  it('負の値は 0 として扱う', () => {
    expect(formatDuration(-30)).toBe('0:00');
  });
});

describe('toMinutesOfDay', () => {
  it('勤務日の 0 時を基準にした経過分を返す', () => {
    expect(toMinutesOfDay('2026-04-01', '2026-04-01T09:15:00')).toBe(555);
  });

  it('翌日の打刻は 1440 を超える値になる', () => {
    expect(toMinutesOfDay('2026-04-01', '2026-04-02T01:30:00')).toBe(1530);
  });

  it('前日の打刻は負の値になる', () => {
    expect(toMinutesOfDay('2026-04-02', '2026-04-01T23:00:00')).toBe(-60);
  });
});

describe('intersectMinutes', () => {
  it('2 つの区間の重なりの長さを返す', () => {
    expect(intersectMinutes([540, 1080], [600, 700])).toBe(100);
    expect(intersectMinutes([540, 1080], [1000, 1200])).toBe(80);
  });

  it('重ならない場合は 0 を返す', () => {
    expect(intersectMinutes([540, 600], [700, 800])).toBe(0);
    expect(intersectMinutes([540, 600], [600, 800])).toBe(0);
  });
});

describe('日付ユーティリティ', () => {
  it('addDays は日付を加算する', () => {
    expect(addDays('2026-04-01', 1)).toBe('2026-04-02');
    expect(addDays('2026-04-30', 1)).toBe('2026-05-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
  });

  it('eachDateInRange は範囲内の日付を列挙する', () => {
    expect(eachDateInRange('2026-04-01', '2026-04-04')).toEqual([
      '2026-04-01',
      '2026-04-02',
      '2026-04-03',
      '2026-04-04',
    ]);
    expect(eachDateInRange('2026-04-01', '2026-04-01')).toEqual(['2026-04-01']);
  });

  it('monthRange は対象月の初日と末日を返す', () => {
    expect(monthRange('2026-04')).toEqual({ start: '2026-04-01', end: '2026-04-30' });
    expect(monthRange('2024-02')).toEqual({ start: '2024-02-01', end: '2024-02-29' });
    expect(monthRange('2026-12')).toEqual({ start: '2026-12-01', end: '2026-12-31' });
  });

  it('isSameMonth は同一年月かを判定する', () => {
    expect(isSameMonth('2026-04-01', '2026-04')).toBe(true);
    expect(isSameMonth('2026-05-01', '2026-04')).toBe(false);
  });
});
