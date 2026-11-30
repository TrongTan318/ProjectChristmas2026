'use client';

import { useId, useState } from 'react';
import { BalancedText } from '@/components/site/BalancedText';

const WIDTHS = {
  desktop: { label: 'Máy tính', maxWidth: '48rem', font: '1.25rem' }, // = khung max-w-3xl, chữ sm:text-xl trên trang tác phẩm
  phone: { label: 'Điện thoại', maxWidth: '358px', font: '1.125rem' }, // màn 390px trừ lề 2×16px, chữ text-lg
} as const;
type Width = keyof typeof WIDTHS;

/**
 * Ô "Mô tả ngắn": nhấn Enter để xuống dòng đúng chỗ muốn; khung xem trước căn giữa, chữ sáng trên nền tối
 * giống đầu trang tác phẩm, đổi được bề rộng Máy tính / Điện thoại để thấy chữ ngắt dòng thế nào.
 * Không bọc trong <label> của `Field` (nhãn bọc nút sẽ kích hoạt nút đầu tiên khi bấm vào nhãn).
 */
export function ShortTextField({
  name,
  label,
  defaultValue,
  maxLength,
  rows = 4,
}: {
  name: string;
  label: string;
  defaultValue: string;
  maxLength: number;
  rows?: number;
}) {
  const id = useId();
  const [value, setValue] = useState(defaultValue);
  const [width, setWidth] = useState<Width>('desktop');
  const w = WIDTHS[width];

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-medium text-zinc-800">
        {label}
      </label>
      <textarea
        id={id}
        name={name}
        rows={rows}
        maxLength={maxLength}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        aria-describedby={`${id}-hint`}
        className="w-full resize-y rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm leading-relaxed text-zinc-900 shadow-sm focus:border-burgundy focus:ring-2 focus:ring-burgundy/20 focus:outline-none"
      />
      <p id={`${id}-hint`} className="text-xs text-zinc-500">
        Hiển thị đầu trang tác phẩm và trên thẻ sản phẩm (thẻ chỉ hiện 2 dòng đầu). Nhấn <strong>Enter</strong> để xuống dòng đúng chỗ
        bạn muốn — nếu không, chữ tự ngắt dòng cân đối.
        <span className="float-right tabular-nums">
          {value.length.toLocaleString('vi-VN')}/{maxLength.toLocaleString('vi-VN')}
        </span>
      </p>

      <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold tracking-wide text-zinc-600 uppercase">Xem trước — đầu trang tác phẩm</p>
          <div role="group" aria-label="Bề rộng xem trước" className="inline-flex rounded-md border border-zinc-300 bg-white p-0.5 text-xs">
            {(Object.keys(WIDTHS) as Width[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setWidth(k)}
                aria-pressed={width === k}
                className={`min-h-8 rounded px-3 font-medium ${width === k ? 'bg-burgundy text-white' : 'text-zinc-700 hover:bg-zinc-100'}`}
              >
                {WIDTHS[k].label}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto rounded-md bg-ink px-4 py-6">
          {/* Khung đúng bề rộng trang thật; BalancedText tự cân dòng y như trên trang tác phẩm */}
          <div className="mx-auto text-center" style={{ maxWidth: w.maxWidth, fontSize: w.font }}>
            {value.trim() ? (
              <BalancedText
                key={width}
                text={value.trim()}
                className={`leading-relaxed whitespace-pre-line text-ivory/85 ${width === 'phone' ? 'text-pretty' : 'text-balance'}`}
              />
            ) : (
              <p className="text-sm text-ivory/40 italic">Chưa có mô tả ngắn.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
