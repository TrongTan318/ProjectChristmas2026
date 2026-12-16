/**
 * Màn chào Giáng Sinh (lời chúc): khi nào hiện cho khách.
 * - auto: tự bật trong khung giờ (mặc định 0h 24/12 → hết 25/12 giờ Việt Nam của năm cuộc thi)
 * - on:   bật ngay, không theo giờ
 * - off:  tắt hẳn
 */
export type GreetingMode = 'auto' | 'on' | 'off';

export const GREETING_MODES: readonly GreetingMode[] = ['auto', 'on', 'off'];

export interface GreetingWindowInput {
  mode: GreetingMode;
  /** Giờ bắt đầu / kết thúc admin đặt; null = dùng mặc định theo năm. */
  startAt: Date | null;
  endAt: Date | null;
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** 0h 24/12 → 23:59:59 25/12 (giờ Việt Nam) của năm `year`, trả về UTC. */
export function defaultGreetingWindow(year: number): { startAt: Date; endAt: Date } {
  return {
    startAt: new Date(Date.UTC(year, 11, 24, 0, 0, 0) - VN_OFFSET_MS),
    endAt: new Date(Date.UTC(year, 11, 25, 23, 59, 59) - VN_OFFSET_MS),
  };
}

/** Khung giờ thật sự dùng: giờ admin đặt, thiếu thì lấy mặc định. */
export function resolveGreetingWindow(input: GreetingWindowInput, year: number): { startAt: Date; endAt: Date } {
  const def = defaultGreetingWindow(year);
  return { startAt: input.startAt ?? def.startAt, endAt: input.endAt ?? def.endAt };
}

export function isGreetingActive(input: GreetingWindowInput, year: number, now: Date): boolean {
  if (input.mode === 'off') return false;
  if (input.mode === 'on') return true;
  const { startAt, endAt } = resolveGreetingWindow(input, year);
  const t = now.getTime();
  return t >= startAt.getTime() && t <= endAt.getTime();
}
