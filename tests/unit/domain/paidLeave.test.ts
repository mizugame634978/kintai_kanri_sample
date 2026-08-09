import { describe, expect, it } from 'vitest';
import {
  calculateLeaveBalance,
  grantedDaysForServiceMonths,
  nextGrantSchedule,
} from '@/domain/leave/paidLeave';

describe('grantedDaysForServiceMonths - 労働基準法の付与日数', () => {
  it('入社 6 ヶ月未満は付与なし', () => {
    expect(grantedDaysForServiceMonths(0)).toBe(0);
    expect(grantedDaysForServiceMonths(5)).toBe(0);
  });

  it('継続勤務年数に応じた法定付与日数を返す', () => {
    expect(grantedDaysForServiceMonths(6)).toBe(10); // 6ヶ月
    expect(grantedDaysForServiceMonths(18)).toBe(11); // 1年6ヶ月
    expect(grantedDaysForServiceMonths(30)).toBe(12); // 2年6ヶ月
    expect(grantedDaysForServiceMonths(42)).toBe(14); // 3年6ヶ月
    expect(grantedDaysForServiceMonths(54)).toBe(16); // 4年6ヶ月
    expect(grantedDaysForServiceMonths(66)).toBe(18); // 5年6ヶ月
    expect(grantedDaysForServiceMonths(78)).toBe(20); // 6年6ヶ月
    expect(grantedDaysForServiceMonths(200)).toBe(20); // 以降は上限 20 日
  });
});

describe('nextGrantSchedule - 次回付与日', () => {
  it('入社日から 6 ヶ月後が初回付与日', () => {
    const schedule = nextGrantSchedule('2026-04-01', '2026-05-01');
    expect(schedule.grantDate).toBe('2026-10-01');
    expect(schedule.days).toBe(10);
  });

  it('初回付与後は 1 年ごとに付与される', () => {
    const schedule = nextGrantSchedule('2025-04-01', '2026-05-01');
    expect(schedule.grantDate).toBe('2026-10-01');
    expect(schedule.days).toBe(11);
  });
});

describe('calculateLeaveBalance - 残日数の計算', () => {
  it('付与から消化を差し引いた残日数を返す', () => {
    const balance = calculateLeaveBalance({
      asOf: '2026-05-01',
      grants: [
        { grantDate: '2025-10-01', expiresOn: '2027-09-30', days: 10 },
        { grantDate: '2026-04-01', expiresOn: '2028-03-31', days: 11 },
      ],
      consumedDays: 4.5,
    });

    expect(balance.grantedDays).toBe(21);
    expect(balance.consumedDays).toBe(4.5);
    expect(balance.remainingDays).toBe(16.5);
  });

  it('時効を迎えた付与は残日数から除外する', () => {
    const balance = calculateLeaveBalance({
      asOf: '2026-05-01',
      grants: [
        { grantDate: '2024-04-01', expiresOn: '2026-03-31', days: 10 },
        { grantDate: '2026-04-01', expiresOn: '2028-03-31', days: 11 },
      ],
      consumedDays: 3,
    });

    expect(balance.grantedDays).toBe(11);
    expect(balance.expiredDays).toBe(10);
    expect(balance.remainingDays).toBe(8);
  });

  it('残日数は負にならない', () => {
    const balance = calculateLeaveBalance({
      asOf: '2026-05-01',
      grants: [{ grantDate: '2026-04-01', expiresOn: '2028-03-31', days: 10 }],
      consumedDays: 12,
    });

    expect(balance.remainingDays).toBe(0);
  });

  it('年 5 日の取得義務に対する不足日数を算出する', () => {
    const balance = calculateLeaveBalance({
      asOf: '2027-01-01',
      grants: [{ grantDate: '2026-04-01', expiresOn: '2028-03-31', days: 10 }],
      consumedDays: 2,
    });

    expect(balance.mandatoryShortfallDays).toBe(3);
  });

  it('年 5 日以上取得済みなら義務不足はない', () => {
    const balance = calculateLeaveBalance({
      asOf: '2027-01-01',
      grants: [{ grantDate: '2026-04-01', expiresOn: '2028-03-31', days: 10 }],
      consumedDays: 6,
    });

    expect(balance.mandatoryShortfallDays).toBe(0);
  });

  it('付与日数が 10 日未満なら取得義務の対象外', () => {
    const balance = calculateLeaveBalance({
      asOf: '2027-01-01',
      grants: [{ grantDate: '2026-04-01', expiresOn: '2028-03-31', days: 5 }],
      consumedDays: 0,
    });

    expect(balance.mandatoryShortfallDays).toBe(0);
  });
});
