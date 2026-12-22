'use client';

import { useState } from 'react';
import { ActionForm } from '@/components/admin/ActionForm';
import { Badge, btn, Card, Field, Input, Select } from '@/components/admin/ui';
import {
  isOverridden,
  MAX_RESULT_STATS,
  MAX_STAT_LABEL,
  QUICK_ADD_LABELS,
  RESULT_STAT_SOURCES,
  resolveResultStats,
  SOURCE_LABELS,
  type ResultStatConfig,
  type ResultStatSource,
  type ResultStatTotals,
} from '@/domain/result-stats';
import { cn, formatNumber } from '@/lib/format';
import { updateResultStats } from './actions';

/** Dòng đang sửa: số giữ dạng chuỗi để ô nhập trống được. */
type Row = Omit<ResultStatConfig, 'value'> & { value: string };

const toRow = (c: ResultStatConfig): Row => ({ ...c, value: c.value === null ? '' : String(c.value) });

function toConfig(r: Row): ResultStatConfig {
  const digits = r.value.replace(/[.,\s]/g, '');
  return { ...r, label: r.label.trim(), value: digits === '' ? null : Number(digits) };
}

function newId(): string {
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function ResultStatsEditor({ initial, totals }: { initial: ResultStatConfig[]; totals: ResultStatTotals }) {
  const [rows, setRows] = useState<Row[]>(() => initial.map(toRow));

  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) =>
    setRows((rs) => {
      const j = i + d;
      if (j < 0 || j >= rs.length) return rs;
      const next = [...rs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const add = (label: string, source: ResultStatSource = 'manual') =>
    setRows((rs) => (rs.length >= MAX_RESULT_STATS ? rs : [...rs, { id: newId(), label, source, value: '', hidden: false }]));
  const remove = (i: number) => setRows((rs) => rs.filter((_, j) => j !== i));

  const configs = rows.map(toConfig);
  const preview = resolveResultStats(
    configs.map((c) => ({ ...c, value: c.value !== null && Number.isFinite(c.value) ? c.value : null })),
    totals,
  );
  const full = rows.length >= MAX_RESULT_STATS;

  return (
    <div className="space-y-6">
      <Card title="Xem trước">
        {preview.length === 0 ? (
          <p className="text-sm text-zinc-500">Không có ô nào đang hiện — trang Kết quả sẽ chỉ có bảng xếp hạng.</p>
        ) : (
          <div className="flex flex-wrap justify-center gap-3 rounded-xl bg-[#1f0a09] p-4">
            {preview.map((s) => (
              <div key={s.id} className="w-[calc(50%-0.375rem)] rounded-xl border border-[#D4AF37]/30 bg-black/30 p-4 text-center sm:w-[calc(25%-0.5625rem)]">
                <div className="font-serif text-2xl font-bold text-[#E8CB6A] sm:text-3xl">{formatNumber(s.value)}</div>
                <div className="mt-1 text-sm text-[#F5F0E6]/70">{s.label}</div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <ActionForm action={updateResultStats} className="space-y-6">
        <input type="hidden" name="stats" value={JSON.stringify(configs)} />

        <Card title={`Các ô (${rows.length}/${MAX_RESULT_STATS})`}>
          <ol className="space-y-3">
            {rows.map((r, i) => {
              const auto = r.source === 'manual' ? null : totals[r.source];
              const c = configs[i];
              return (
                <li key={r.id} className={cn('rounded-xl border border-zinc-200 bg-white p-3 sm:p-4', r.hidden && 'opacity-60')}>
                  <div className="grid gap-3 sm:grid-cols-[2fr_2fr_1.5fr]">
                    <Field label={`Ô ${i + 1} · Tiêu đề`}>
                      <Input value={r.label} maxLength={MAX_STAT_LABEL} required onChange={(e) => update(i, { label: e.target.value })} />
                    </Field>
                    <Field label="Nguồn số">
                      <Select value={r.source} onChange={(e) => update(i, { source: e.target.value as ResultStatSource })}>
                        {RESULT_STAT_SOURCES.map((s) => (
                          <option key={s} value={s}>
                            {SOURCE_LABELS[s]}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field
                      label="Số tự nhập"
                      hint={auto === null ? 'Để trống = 0' : `Để trống = số thật: ${formatNumber(auto)}`}
                    >
                      <Input
                        value={r.value}
                        inputMode="numeric"
                        placeholder={auto === null ? '0' : String(auto)}
                        onChange={(e) => update(i, { value: e.target.value.replace(/[^\d.,\s]/g, '') })}
                      />
                    </Field>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {isOverridden(c) && <Badge tone="amber">Đang ghi đè số thật</Badge>}
                    {r.hidden && <Badge>Đang ẩn</Badge>}
                    <span className="flex-1" />
                    <button type="button" className={btn.ghost} onClick={() => move(i, -1)} disabled={i === 0} aria-label="Lên">
                      ↑ Lên
                    </button>
                    <button type="button" className={btn.ghost} onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label="Xuống">
                      ↓ Xuống
                    </button>
                    <button type="button" className={btn.ghost} onClick={() => update(i, { hidden: !r.hidden })}>
                      {r.hidden ? '👁 Hiện' : '🙈 Ẩn'}
                    </button>
                    <button type="button" className={cn(btn.ghost, 'text-red-700')} onClick={() => remove(i)}>
                      ✕ Xóa
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={btn.secondary} disabled={full} onClick={() => add('Ô mới')}>
              + Thêm ô
            </button>
            {QUICK_ADD_LABELS.map((label) => (
              <button key={label} type="button" className={btn.secondary} disabled={full} onClick={() => add(label)}>
                + {label}
              </button>
            ))}
          </div>
          {full && <p className="mt-2 text-xs text-zinc-500">Tối đa {MAX_RESULT_STATS} ô.</p>}
        </Card>

        <Card title="Lưu thay đổi">
          <Field label="Mật khẩu của bạn (xác nhận) *">
            <Input name="password" type="password" required autoComplete="current-password" className="max-w-xs" />
          </Field>
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="submit" name="intent" value="save" className={btn.primary}>
              Lưu các ô số
            </button>
            <button
              type="submit"
              name="intent"
              value="reset"
              className={btn.secondary}
              onClick={(e) => {
                if (!window.confirm('Khôi phục 4 ô mặc định (Tổng số phiếu, Đã dùng, Còn lại, Hợp lệ) và bỏ mọi số tự nhập?')) e.preventDefault();
              }}
            >
              Khôi phục mặc định
            </button>
          </div>
          <p className="mt-3 text-xs text-zinc-500">
            Trang Kết quả cập nhật trong khoảng 10 giây. Mỗi lần lưu được ghi vào Nhật ký (số cũ → số mới).
          </p>
        </Card>
      </ActionForm>
    </div>
  );
}
