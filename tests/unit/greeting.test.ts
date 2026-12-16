import { describe, expect, it } from 'vitest';
import { defaultGreetingWindow, isGreetingActive, resolveGreetingWindow } from '@/domain/greeting';

const vn = (s: string) => new Date(`${s}+07:00`);
const auto = { mode: 'auto' as const, startAt: null, endAt: null };

describe('màn chào Giáng Sinh', () => {
  it('khung mặc định: 0h 24/12 → 23:59:59 25/12 giờ Việt Nam', () => {
    const w = defaultGreetingWindow(2026);
    expect(w.startAt.toISOString()).toBe('2026-12-23T17:00:00.000Z');
    expect(w.endAt.toISOString()).toBe('2026-12-25T16:59:59.000Z');
  });

  it('tự động: chỉ bật trong khung giờ', () => {
    expect(isGreetingActive(auto, 2026, vn('2026-12-23T23:59:59'))).toBe(false);
    expect(isGreetingActive(auto, 2026, vn('2026-12-24T00:00:00'))).toBe(true);
    expect(isGreetingActive(auto, 2026, vn('2026-12-24T20:30:00'))).toBe(true);
    expect(isGreetingActive(auto, 2026, vn('2026-12-25T23:59:59'))).toBe(true);
    expect(isGreetingActive(auto, 2026, vn('2026-12-26T00:00:00'))).toBe(false);
  });

  it('tự động theo năm của cuộc thi, không bật nhầm năm khác', () => {
    expect(isGreetingActive(auto, 2027, vn('2026-12-24T12:00:00'))).toBe(false);
    expect(isGreetingActive(auto, 2027, vn('2027-12-24T12:00:00'))).toBe(true);
  });

  it('giờ admin đặt thay cho mặc định (thiếu đầu nào thì đầu đó dùng mặc định)', () => {
    const custom = { mode: 'auto' as const, startAt: vn('2026-12-23T18:00:00'), endAt: null };
    expect(isGreetingActive(custom, 2026, vn('2026-12-23T18:30:00'))).toBe(true);
    expect(isGreetingActive(custom, 2026, vn('2026-12-23T17:59:00'))).toBe(false);
    expect(resolveGreetingWindow(custom, 2026).endAt.toISOString()).toBe('2026-12-25T16:59:59.000Z');
  });

  it('bật ngay / tắt không phụ thuộc giờ', () => {
    const off = { ...auto, mode: 'off' as const };
    const on = { ...auto, mode: 'on' as const };
    expect(isGreetingActive(off, 2026, vn('2026-12-24T20:00:00'))).toBe(false);
    expect(isGreetingActive(on, 2026, vn('2026-07-01T08:00:00'))).toBe(true);
  });
});
