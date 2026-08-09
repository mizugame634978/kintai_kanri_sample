import { describe, expect, it } from 'vitest';
import { roundClockIn, roundClockOut, roundBreakSpan } from '@/domain/attendance/rounding';

/**
 * 労働基準法上、労働時間の切り捨ては認められないため、
 * 丸めは常に「労働者に不利にならない方向」に行う。
 *  - 出勤打刻: 切り捨て（早い側）
 *  - 退勤打刻: 切り上げ（遅い側）
 *  - 休憩: 労働時間が短くならないよう、開始は切り上げ・終了は切り捨て
 */
describe('roundClockIn（出勤打刻の丸め）', () => {
  it('丸め単位が 1 分なら丸めない', () => {
    expect(roundClockIn(557, 1)).toBe(557);
  });

  it('15 分単位では早い側に丸める', () => {
    expect(roundClockIn(557, 15)).toBe(555); // 09:17 -> 09:15
    expect(roundClockIn(541, 15)).toBe(540); // 09:01 -> 09:00
    expect(roundClockIn(540, 15)).toBe(540); // ちょうどはそのまま
  });

  it('5 分・10 分単位でも同様に早い側へ丸める', () => {
    expect(roundClockIn(543, 5)).toBe(540);
    expect(roundClockIn(549, 10)).toBe(540);
  });
});

describe('roundClockOut（退勤打刻の丸め）', () => {
  it('丸め単位が 1 分なら丸めない', () => {
    expect(roundClockOut(1093, 1)).toBe(1093);
  });

  it('15 分単位では遅い側に丸める', () => {
    expect(roundClockOut(1082, 15)).toBe(1095); // 18:02 -> 18:15
    expect(roundClockOut(1080, 15)).toBe(1080); // ちょうどはそのまま
  });

  it('日をまたぐ時刻でも丸められる', () => {
    expect(roundClockOut(1562, 15)).toBe(1575); // 26:02 -> 26:15
  });
});

describe('roundBreakSpan（休憩の丸め）', () => {
  it('休憩開始は遅い側、終了は早い側に丸めて労働時間を損なわない', () => {
    expect(roundBreakSpan(722, 782, 15)).toEqual({ start: 735, end: 780 });
  });

  it('丸めた結果、終了が開始より前になる場合は長さ 0 とする', () => {
    expect(roundBreakSpan(721, 729, 15)).toEqual({ start: 735, end: 735 });
  });

  it('丸め単位 1 分ならそのまま', () => {
    expect(roundBreakSpan(722, 782, 1)).toEqual({ start: 722, end: 782 });
  });
});
