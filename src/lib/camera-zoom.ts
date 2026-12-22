/**
 * Zoom camera ở trang Quét phiếu giấy — logic thuần (không DOM).
 * Máy có zoom thật (Chrome Android: `track.getCapabilities().zoom`) thì dùng zoom của camera;
 * không có (iPhone, laptop) thì zoom số: phóng hình xem trước + chỉ đọc vùng giữa khung.
 */

export const DIGITAL_ZOOM = { min: 1, max: 4, step: 0.5 } as const;
/** Giới hạn trên của zoom thật (camera điện thoại có thể tới 10×, quá mờ để đọc mã). */
export const HARDWARE_ZOOM_CAP = 5;

export interface ZoomRange {
  min: number;
  max: number;
  step: number;
}

/** Khoảng zoom dùng được: zoom thật của camera (nếu có, giới hạn 1×–5×) hoặc zoom số 1×–4×. */
export function zoomRange(capability: { min?: number; max?: number; step?: number } | undefined): { range: ZoomRange; hardware: boolean } {
  const min = capability?.min;
  const max = capability?.max;
  if (typeof min === 'number' && typeof max === 'number' && max > min && max > 1) {
    const lo = Math.max(1, min);
    const hi = Math.min(max, HARDWARE_ZOOM_CAP);
    if (hi > lo) return { range: { min: lo, max: hi, step: 0.5 }, hardware: true };
  }
  return { range: { ...DIGITAL_ZOOM }, hardware: false };
}

/** Đưa mức zoom về trong khoảng, làm tròn 0,1. */
export function clampZoom(zoom: number, range: Pick<ZoomRange, 'min' | 'max'>): number {
  if (!Number.isFinite(zoom)) return range.min;
  const z = Math.min(range.max, Math.max(range.min, zoom));
  return Math.round(z * 10) / 10;
}

/** Zoom theo cử chỉ chụm 2 ngón: tỉ lệ khoảng cách ngón tay so với lúc bắt đầu. */
export function pinchZoom(startZoom: number, startDistance: number, distance: number, range: Pick<ZoomRange, 'min' | 'max'>): number {
  if (startDistance <= 0 || distance <= 0) return clampZoom(startZoom, range);
  return clampZoom(startZoom * (distance / startDistance), range);
}

export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/** Vùng giữa khung hình tương ứng mức zoom số (zoom 2× = nửa chiều rộng, nửa chiều cao). */
export function centerCrop(width: number, height: number, zoom: number): CropRect {
  const z = Math.max(1, zoom);
  const sw = Math.max(1, Math.round(width / z));
  const sh = Math.max(1, Math.round(height / z));
  return { sx: Math.round((width - sw) / 2), sy: Math.round((height - sh) / 2), sw, sh };
}

/** Kích thước ảnh đưa vào bộ đọc QR: giữ độ phân giải gốc, chỉ thu nhỏ khi rộng hơn `maxWidth`. */
export function decodeSize(sw: number, sh: number, maxWidth: number): { w: number; h: number } {
  const scale = Math.min(1, maxWidth / sw);
  return { w: Math.max(1, Math.round(sw * scale)), h: Math.max(1, Math.round(sh * scale)) };
}

/** Camera kế tiếp khi bấm "Đổi camera" (vòng lại từ đầu); không có trong danh sách → camera đầu tiên. */
export function nextCameraId(ids: string[], current: string | null): string | null {
  if (ids.length === 0) return null;
  const i = current ? ids.indexOf(current) : -1;
  return ids[(i + 1) % ids.length] ?? null;
}
