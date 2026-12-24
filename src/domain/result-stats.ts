/**
 * Các ô số trên trang /ket-qua (Tổng số phiếu, Phiếu đã dùng…), admin chỉnh ở /admin/ket-qua.
 * Mỗi ô: tiêu đề + nguồn số tự động hoặc "Tự nhập"; ô tự động có số tự nhập thì số đó thay số thật.
 * Chỉ đổi phần hiển thị các ô — bảng xếp hạng, báo cáo luôn dùng số thật.
 */

export type ResultStatSource = 'issued' | 'used' | 'remaining' | 'validVotes' | 'manual';

export const RESULT_STAT_SOURCES: readonly ResultStatSource[] = ['issued', 'used', 'remaining', 'validVotes', 'manual'];

export const SOURCE_LABELS: Record<ResultStatSource, string> = {
  issued: 'Tổng số phiếu (đã dùng + còn lại)',
  used: 'Phiếu đã dùng',
  remaining: 'Phiếu còn lại',
  validVotes: 'Phiếu hợp lệ',
  manual: 'Tự nhập',
};

export interface ResultStatConfig {
  id: string;
  label: string;
  source: ResultStatSource;
  /** null = lấy số tự động của nguồn (nguồn "Tự nhập" thì hiện 0). */
  value: number | null;
  hidden: boolean;
}

export interface ResultStat {
  id: string;
  label: string;
  value: number;
}

export type ResultStatTotals = Record<Exclude<ResultStatSource, 'manual'>, number>;

export const MAX_RESULT_STATS = 12;
export const MAX_STAT_LABEL = 40;
export const MAX_STAT_VALUE = 999_999_999;

export const DEFAULT_RESULT_STATS: readonly ResultStatConfig[] = [
  { id: 'issued', label: 'Tổng số phiếu', source: 'issued', value: null, hidden: false },
  { id: 'used', label: 'Phiếu đã dùng', source: 'used', value: null, hidden: false },
  { id: 'remaining', label: 'Phiếu còn lại', source: 'remaining', value: null, hidden: false },
  { id: 'validVotes', label: 'Phiếu hợp lệ', source: 'validVotes', value: null, hidden: false },
];

/** Ô thêm nhanh ở trang admin — đều là ô tự nhập. */
export const QUICK_ADD_LABELS = ['Phiếu bán ra', 'Phiếu in thực tế', 'Phiếu hủy'] as const;

/** Số hiện trên từng ô (bỏ ô ẩn), giữ thứ tự admin xếp. */
export function resolveResultStats(configs: readonly ResultStatConfig[], totals: ResultStatTotals): ResultStat[] {
  return configs
    .filter((c) => !c.hidden)
    .map((c) => ({
      id: c.id,
      label: c.label,
      value: c.value ?? (c.source === 'manual' ? 0 : totals[c.source]),
    }));
}

/** Ô đang hiện số tự nhập thay cho số tự động (để admin thấy cảnh báo). */
export function isOverridden(c: ResultStatConfig): boolean {
  return c.source !== 'manual' && c.value !== null;
}

/**
 * Kiểm tra danh sách ô gửi từ form admin. Trả lỗi bằng tiếng Việt, hoặc danh sách đã chuẩn hóa
 * (tiêu đề đã cắt khoảng trắng, số nguyên ≥ 0, id không trùng).
 */
export function parseResultStats(input: unknown): { ok: true; stats: ResultStatConfig[] } | { ok: false; error: string } {
  if (!Array.isArray(input)) return { ok: false, error: 'Dữ liệu ô số không hợp lệ' };
  if (input.length > MAX_RESULT_STATS) return { ok: false, error: `Tối đa ${MAX_RESULT_STATS} ô` };
  const ids = new Set<string>();
  const stats: ResultStatConfig[] = [];
  for (const [i, raw] of input.entries()) {
    const n = i + 1;
    if (typeof raw !== 'object' || raw === null) return { ok: false, error: `Ô ${n} không hợp lệ` };
    const r = raw as Record<string, unknown>;
    const id = typeof r.id === 'string' ? r.id.trim() : '';
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || ids.has(id)) return { ok: false, error: `Ô ${n}: mã ô không hợp lệ` };
    ids.add(id);
    const label = typeof r.label === 'string' ? r.label.replace(/\s+/g, ' ').trim() : '';
    if (!label) return { ok: false, error: `Ô ${n}: chưa nhập tiêu đề` };
    if (label.length > MAX_STAT_LABEL) return { ok: false, error: `Ô ${n}: tiêu đề tối đa ${MAX_STAT_LABEL} ký tự` };
    if (!RESULT_STAT_SOURCES.includes(r.source as ResultStatSource)) return { ok: false, error: `Ô ${n}: nguồn số không hợp lệ` };
    let value: number | null = null;
    if (r.value !== null && r.value !== undefined && r.value !== '') {
      const v = typeof r.value === 'number' ? r.value : Number(String(r.value).replace(/[.,\s]/g, ''));
      if (!Number.isInteger(v) || v < 0 || v > MAX_STAT_VALUE) return { ok: false, error: `Ô ${n}: số phải là số nguyên từ 0 đến ${MAX_STAT_VALUE.toLocaleString('vi-VN')}` };
      value = v;
    }
    stats.push({ id, label, source: r.source as ResultStatSource, value, hidden: r.hidden === true });
  }
  return { ok: true, stats };
}

/** Ghi chú dưới các ô số trên /ket-qua (ký hiệu định dạng như "Ý nghĩa tác phẩm"); chưa lưu = nội dung này. */
export const DEFAULT_RESULTS_NOTE = [
  '**Điểm Sticker** (có 2 loại sticker):',
  '• Sticker của Thiếu Nhi: 1 sticker = **1 điểm**',
  '• Sticker của BGK - Quý Ân Nhân: 1 sticker = **30 điểm**',
].join('\n');

export const MAX_RESULTS_NOTE = 2000;
