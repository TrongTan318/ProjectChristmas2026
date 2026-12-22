import { describe, expect, it } from 'vitest';
import { centerCrop, clampZoom, decodeSize, DIGITAL_ZOOM, nextCameraId, pinchZoom, zoomRange } from '@/lib/camera-zoom';

describe('zoomRange', () => {
  it('có zoom thật → dùng zoom camera, giới hạn 1×–5×', () => {
    expect(zoomRange({ min: 1, max: 10, step: 0.1 })).toEqual({ range: { min: 1, max: 5, step: 0.5 }, hardware: true });
    expect(zoomRange({ min: 0.5, max: 3 })).toEqual({ range: { min: 1, max: 3, step: 0.5 }, hardware: true });
  });
  it('không có / không phóng được → zoom số 1×–4×', () => {
    expect(zoomRange(undefined)).toEqual({ range: { ...DIGITAL_ZOOM }, hardware: false });
    expect(zoomRange({ min: 1, max: 1 })).toMatchObject({ hardware: false });
    expect(zoomRange({ min: 0.5, max: 1 })).toMatchObject({ hardware: false });
  });
});

describe('clampZoom / pinchZoom', () => {
  const r = { min: 1, max: 4 };
  it('giữ trong khoảng, làm tròn 0,1', () => {
    expect(clampZoom(0.3, r)).toBe(1);
    expect(clampZoom(9, r)).toBe(4);
    expect(clampZoom(2.04, r)).toBe(2);
    expect(clampZoom(Number.NaN, r)).toBe(1);
  });
  it('chụm ngón: tách xa gấp đôi → zoom gấp đôi', () => {
    expect(pinchZoom(1.5, 100, 200, r)).toBe(3);
    expect(pinchZoom(2, 200, 100, r)).toBe(1);
    expect(pinchZoom(2, 0, 100, r)).toBe(2);
  });
});

describe('centerCrop / decodeSize', () => {
  it('zoom 1× = cả khung; 2× = vùng giữa nửa chiều', () => {
    expect(centerCrop(1280, 720, 1)).toEqual({ sx: 0, sy: 0, sw: 1280, sh: 720 });
    expect(centerCrop(1280, 720, 2)).toEqual({ sx: 320, sy: 180, sw: 640, sh: 360 });
  });
  it('zoom số giữ độ phân giải gốc khi vùng cắt đã nhỏ', () => {
    expect(decodeSize(1280, 720, 720)).toEqual({ w: 720, h: 405 });
    expect(decodeSize(640, 360, 720)).toEqual({ w: 640, h: 360 });
  });
});

describe('nextCameraId', () => {
  it('vòng qua các camera', () => {
    expect(nextCameraId(['a', 'b', 'c'], 'a')).toBe('b');
    expect(nextCameraId(['a', 'b', 'c'], 'c')).toBe('a');
    expect(nextCameraId(['a', 'b'], 'x')).toBe('a');
    expect(nextCameraId([], 'a')).toBeNull();
  });
});
