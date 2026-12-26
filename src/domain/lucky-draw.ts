/**
 * Quay số may mắn — logic thuần (dùng được ở cả server và trình duyệt, không import Node/Next/Prisma).
 * Số trúng luôn do server bốc; phần ở đây chỉ tính tốc độ và lịch dừng của hiệu ứng.
 */

export const SPIN_SECONDS_MIN = 2;
export const SPIN_SECONDS_MAX = 30;
export const SPIN_SECONDS_DEFAULT = 6;
export const FLIP_SPEED_MIN = 1;
export const FLIP_SPEED_MAX = 5;
export const FLIP_SPEED_DEFAULT = 3;
export const MIN_REELS = 4;
/** Cỡ số may mắn trên trang chủ + /ket-qua, % so với cỡ gốc (100% = cỡ trước khi có cài đặt này). */
export const NUMBER_SCALE_MIN = 80;
export const NUMBER_SCALE_MAX = 250;
export const NUMBER_SCALE_DEFAULT = 150;

/** % cỡ số → hệ số nhân cho CSS (`--lucky-num`), luôn trong khoảng cho phép; giá trị lạ → mặc định. */
export function numberScaleFactor(percent: number): number {
  if (!Number.isFinite(percent)) return NUMBER_SCALE_DEFAULT / 100;
  const p = Math.min(NUMBER_SCALE_MAX, Math.max(NUMBER_SCALE_MIN, Math.round(percent)));
  return p / 100;
}

/** Nhãn cho 5 mức "Tốc độ nhảy số" ở trang admin. */
export const FLIP_SPEED_LABELS = ['Chậm', 'Vừa', 'Nhanh', 'Rất nhanh', 'Cực nhanh'] as const;

/** Khoảng thời gian giữa 2 lần nhảy số (ms) theo mức tốc độ 1 → 5. */
const FLIP_MS = [150, 105, 72, 48, 30] as const;

function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function clampSpinSeconds(value: number): number {
  return clampInt(value, SPIN_SECONDS_MIN, SPIN_SECONDS_MAX, SPIN_SECONDS_DEFAULT);
}

export function clampFlipSpeed(value: number): number {
  return clampInt(value, FLIP_SPEED_MIN, FLIP_SPEED_MAX, FLIP_SPEED_DEFAULT);
}

export function flipIntervalMs(speed: number): number {
  return FLIP_MS[clampFlipSpeed(speed) - 1];
}

/** Số ô số trên màn hình: tối thiểu 4 (giống số in trên phiếu "0123"), nhiều hơn nếu seri lớn hơn 9999. */
export function reelCount(maxSerial: number): number {
  const len = Number.isFinite(maxSerial) && maxSerial > 0 ? String(Math.floor(maxSerial)).length : 0;
  return Math.max(MIN_REELS, len);
}

/** Số seri thành dãy chữ số, đệm 0 bên trái cho đủ số ô. */
export function serialDigits(serial: number, reels: number): number[] {
  return String(Math.max(0, Math.floor(serial)))
    .padStart(reels, '0')
    .split('')
    .map(Number);
}

export function formatLuckySerial(serial: number, reels = MIN_REELS): string {
  return serialDigits(serial, reels).join('');
}

/**
 * Thời điểm (ms tính từ lúc bắt đầu quay) từng ô dừng, trái → phải. Các ô đầu dừng đều nhau trong
 * khoảng 45%–75% thời gian; ô cuối dừng đúng lúc hết giờ, cách ô kế cuối một quãng dài để tạo hồi hộp.
 */
export function reelStopTimes(totalMs: number, reels: number): number[] {
  const n = Math.max(1, Math.floor(reels));
  const total = Math.max(0, totalMs);
  if (n === 1) return [total];
  const first = 0.45;
  const beforeLast = 0.75;
  const times: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const f = n === 2 ? first : first + ((beforeLast - first) * i) / (n - 2);
    times.push(Math.round(total * f));
  }
  times.push(Math.round(total));
  return times;
}

/** Quãng chậm dần trước khi một ô dừng (ms): ô cuối chậm lâu hơn hẳn. */
export function slowdownMs(totalMs: number, isLast: boolean): number {
  const total = Math.max(0, totalMs);
  return Math.round(isLast ? Math.min(3500, total * 0.25) : Math.min(1200, total * 0.12));
}

/**
 * Khoảng nhảy số tại thời điểm `elapsed` của một ô: giữ tốc độ gốc, vào quãng chậm dần thì giãn ra
 * tới ~6 lần (ease-in bậc 2) để người xem thấy số "lết" dần tới kết quả.
 */
export function flipIntervalAt(baseMs: number, elapsed: number, stopAt: number, slowMs: number): number {
  if (slowMs <= 0 || elapsed <= stopAt - slowMs) return baseMs;
  const t = Math.min(1, Math.max(0, (elapsed - (stopAt - slowMs)) / slowMs));
  return Math.round(baseMs * (1 + 5 * t * t));
}

/**
 * Đánh số thứ tự cho các lượt quay (truyền vào theo thứ tự quay, cũ → mới):
 * lượt thật và lượt quay thử đếm riêng, để số thứ tự giải thật không bị lượt thử chen vào.
 */
export function numberLuckyDraws<T extends { isTest: boolean }>(rows: readonly T[]): (T & { ordinal: number })[] {
  let real = 0;
  let test = 0;
  return rows.map((r) => ({ ...r, ordinal: r.isTest ? ++test : ++real }));
}

/** Thông tin hiện kèm số trúng ở trang chủ + /ket-qua, admin bật/tắt ở /admin/lucky-draw. */
export interface LuckyFieldVisibility {
  prize: boolean;
  winner: boolean;
  status: boolean;
}

/**
 * Bỏ dữ liệu của mục đang tắt TRƯỚC khi gửi ra trình duyệt (không chỉ ẩn trên giao diện):
 * tắt giải thưởng → prizeName null; tắt chủ nhân → winnerName null; tắt trạng thái → claimed false.
 */
export function applyLuckyVisibility<T extends { prizeName: string | null; winnerName: string | null; claimed: boolean }>(
  item: T,
  show: LuckyFieldVisibility,
): T {
  return {
    ...item,
    prizeName: show.prize ? item.prizeName : null,
    winnerName: show.winner ? item.winnerName : null,
    claimed: show.status ? item.claimed : false,
  };
}
