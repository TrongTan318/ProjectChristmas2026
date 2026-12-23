import { describe, expect, it } from 'vitest';
import { parseRichText } from '@/lib/rich-text';
import {
  DEFAULT_RESULT_STATS,
  DEFAULT_RESULTS_NOTE,
  MAX_RESULTS_NOTE,
  isOverridden,
  MAX_RESULT_STATS,
  parseResultStats,
  resolveResultStats,
  type ResultStatConfig,
} from '@/domain/result-stats';

const totals = { issued: 3999, used: 360, remaining: 3639, validVotes: 360 };

describe('resolveResultStats', () => {
  it('mặc định = 4 ô số thật như trước', () => {
    expect(resolveResultStats(DEFAULT_RESULT_STATS, totals)).toEqual([
      { id: 'issued', label: 'Tổng số phiếu', value: 3999 },
      { id: 'used', label: 'Phiếu đã dùng', value: 360 },
      { id: 'remaining', label: 'Phiếu còn lại', value: 3639 },
      { id: 'validVotes', label: 'Phiếu hợp lệ', value: 360 },
    ]);
  });

  it('số tự nhập thay số thật; trống thì lấy số thật; ô tự nhập trống = 0; ô ẩn bị bỏ, giữ thứ tự', () => {
    const configs: ResultStatConfig[] = [
      { id: 'a', label: 'Phiếu bán ra', source: 'manual', value: 4200, hidden: false },
      { id: 'b', label: 'Tổng', source: 'issued', value: 5000, hidden: false },
      { id: 'c', label: 'Đã dùng', source: 'used', value: null, hidden: false },
      { id: 'd', label: 'Phiếu hủy', source: 'manual', value: null, hidden: false },
      { id: 'e', label: 'Ẩn', source: 'remaining', value: null, hidden: true },
    ];
    expect(resolveResultStats(configs, totals)).toEqual([
      { id: 'a', label: 'Phiếu bán ra', value: 4200 },
      { id: 'b', label: 'Tổng', value: 5000 },
      { id: 'c', label: 'Đã dùng', value: 360 },
      { id: 'd', label: 'Phiếu hủy', value: 0 },
    ]);
  });

  it('số tự nhập bằng 0 vẫn là số tự nhập', () => {
    expect(resolveResultStats([{ id: 'x', label: 'X', source: 'used', value: 0, hidden: false }], totals)[0].value).toBe(0);
  });
});

describe('isOverridden', () => {
  it('chỉ ô tự động có số tự nhập', () => {
    expect(isOverridden({ id: 'a', label: 'a', source: 'used', value: 5, hidden: false })).toBe(true);
    expect(isOverridden({ id: 'a', label: 'a', source: 'used', value: null, hidden: false })).toBe(false);
    expect(isOverridden({ id: 'a', label: 'a', source: 'manual', value: 5, hidden: false })).toBe(false);
  });
});

describe('parseResultStats', () => {
  const ok = (input: unknown) => {
    const r = parseResultStats(input);
    if (!r.ok) throw new Error(r.error);
    return r.stats;
  };

  it('chuẩn hóa tiêu đề, số có dấu chấm / phẩy, giá trị trống', () => {
    expect(
      ok([
        { id: 'a', label: '  Phiếu   bán ra ', source: 'manual', value: '4.200', hidden: false },
        { id: 'b', label: 'Tổng', source: 'issued', value: '', hidden: true },
        { id: 'c', label: 'Dùng', source: 'used', value: null },
        { id: 'd', label: 'Hợp lệ', source: 'validVotes', value: 12 },
      ]),
    ).toEqual([
      { id: 'a', label: 'Phiếu bán ra', source: 'manual', value: 4200, hidden: false },
      { id: 'b', label: 'Tổng', source: 'issued', value: null, hidden: true },
      { id: 'c', label: 'Dùng', source: 'used', value: null, hidden: false },
      { id: 'd', label: 'Hợp lệ', source: 'validVotes', value: 12, hidden: false },
    ]);
  });

  it('cho phép danh sách rỗng và nhận lại mặc định', () => {
    expect(ok([])).toEqual([]);
    expect(ok(DEFAULT_RESULT_STATS)).toEqual(DEFAULT_RESULT_STATS);
  });

  it.each([
    ['không phải mảng', { a: 1 }],
    ['thiếu tiêu đề', [{ id: 'a', label: '  ', source: 'manual', value: 1 }]],
    ['tiêu đề quá dài', [{ id: 'a', label: 'x'.repeat(41), source: 'manual', value: 1 }]],
    ['nguồn lạ (vd phiếu vô hiệu)', [{ id: 'a', label: 'A', source: 'revoked', value: null }]],
    ['số âm', [{ id: 'a', label: 'A', source: 'manual', value: -1 }]],
    ['số lẻ', [{ id: 'a', label: 'A', source: 'manual', value: 1.5 }]],
    ['chữ', [{ id: 'a', label: 'A', source: 'manual', value: 'hơn 100' }]],
    ['quá lớn', [{ id: 'a', label: 'A', source: 'manual', value: 1_000_000_000 }]],
    ['trùng id', [{ id: 'a', label: 'A', source: 'used' }, { id: 'a', label: 'B', source: 'used' }]],
    ['id lạ', [{ id: '<script>', label: 'A', source: 'used' }]],
    ['quá nhiều ô', Array.from({ length: MAX_RESULT_STATS + 1 }, (_, i) => ({ id: `s${i}`, label: 'A', source: 'used' }))],
  ])('từ chối: %s', (_name, input) => {
    expect(parseResultStats(input).ok).toBe(false);
  });
});

describe('DEFAULT_RESULTS_NOTE', () => {
  it('Điểm Sticker: dòng tiêu đề + danh sách 2 loại sticker', () => {
    const blocks = parseRichText(DEFAULT_RESULTS_NOTE);
    expect(blocks.map((b) => b.type)).toEqual(['paragraph', 'list']);
    const list = blocks[1];
    expect(list.type === 'list' && list.items).toHaveLength(2);
    expect(DEFAULT_RESULTS_NOTE).toContain('1 sticker = **30 điểm**');
    expect(DEFAULT_RESULTS_NOTE.length).toBeLessThan(MAX_RESULTS_NOTE);
  });
});
