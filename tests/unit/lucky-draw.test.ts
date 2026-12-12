import { describe, expect, it } from 'vitest';
import {
  clampFlipSpeed,
  clampSpinSeconds,
  flipIntervalAt,
  flipIntervalMs,
  formatLuckySerial,
  numberLuckyDraws,
  reelCount,
  reelStopTimes,
  serialDigits,
  slowdownMs,
} from '@/domain/lucky-draw';

describe('giới hạn cài đặt', () => {
  it('thời gian quay nằm trong 2–30 giây, giá trị lạ về mặc định', () => {
    expect(clampSpinSeconds(1)).toBe(2);
    expect(clampSpinSeconds(99)).toBe(30);
    expect(clampSpinSeconds(7.6)).toBe(8);
    expect(clampSpinSeconds(Number.NaN)).toBe(6);
  });
  it('tốc độ nhảy số 1–5, mức cao nhảy nhanh hơn', () => {
    expect(clampFlipSpeed(0)).toBe(1);
    expect(clampFlipSpeed(9)).toBe(5);
    expect(flipIntervalMs(5)).toBeLessThan(flipIntervalMs(1));
    expect(flipIntervalMs(Number.NaN)).toBe(flipIntervalMs(3));
  });
});

describe('ô số', () => {
  it('ít nhất 4 ô như số in trên phiếu, nhiều hơn khi seri ≥ 10000', () => {
    expect(reelCount(0)).toBe(4);
    expect(reelCount(5000)).toBe(4);
    expect(reelCount(12345)).toBe(5);
  });
  it('đệm số 0 bên trái', () => {
    expect(serialDigits(7, 4)).toEqual([0, 0, 0, 7]);
    expect(serialDigits(1234, 4)).toEqual([1, 2, 3, 4]);
    expect(formatLuckySerial(42)).toBe('0042');
  });
});

describe('lịch dừng', () => {
  it('dừng lần lượt trái → phải, ô cuối dừng đúng lúc hết giờ', () => {
    const t = reelStopTimes(6000, 4);
    expect(t).toHaveLength(4);
    for (let i = 1; i < t.length; i++) expect(t[i]).toBeGreaterThan(t[i - 1]);
    expect(t[3]).toBe(6000);
  });
  it('khoảng chờ ô cuối dài nhất (hồi hộp)', () => {
    const t = reelStopTimes(8000, 4);
    const gaps = t.slice(1).map((v, i) => v - t[i]);
    expect(gaps[gaps.length - 1]).toBeGreaterThan(Math.max(...gaps.slice(0, -1)));
  });
  it('1 ô hoặc thời gian âm không lỗi', () => {
    expect(reelStopTimes(3000, 1)).toEqual([3000]);
    expect(reelStopTimes(-5, 2)).toEqual([0, 0]);
  });
  it('quãng chậm dần của ô cuối dài hơn các ô khác', () => {
    expect(slowdownMs(6000, true)).toBeGreaterThan(slowdownMs(6000, false));
  });
  it('nhảy số chậm dần khi sắp dừng', () => {
    const base = 50;
    expect(flipIntervalAt(base, 1000, 5000, 1000)).toBe(base);
    const mid = flipIntervalAt(base, 4500, 5000, 1000);
    const end = flipIntervalAt(base, 5000, 5000, 1000);
    expect(mid).toBeGreaterThan(base);
    expect(end).toBeGreaterThan(mid);
    expect(end).toBe(base * 6);
  });
});

describe('đánh số lượt quay (quay thật / quay thử)', () => {
  it('đếm riêng lượt thật và lượt thử, giữ thứ tự', () => {
    const rows = [
      { id: 'a', isTest: true },
      { id: 'b', isTest: false },
      { id: 'c', isTest: true },
      { id: 'd', isTest: false },
    ];
    expect(numberLuckyDraws(rows).map((r) => [r.id, r.ordinal])).toEqual([
      ['a', 1],
      ['b', 1],
      ['c', 2],
      ['d', 2],
    ]);
  });
  it('xóa lượt thử không làm đổi số thứ tự lượt thật', () => {
    const rows = [
      { id: 'a', isTest: true },
      { id: 'b', isTest: false },
      { id: 'c', isTest: false },
    ];
    const real = numberLuckyDraws(rows.filter((r) => !r.isTest));
    expect(numberLuckyDraws(rows).filter((r) => !r.isTest)).toEqual(real);
  });
  it('danh sách rỗng', () => {
    expect(numberLuckyDraws([])).toEqual([]);
  });
});
