'use client';

import { useState } from 'react';
import { NUMBER_SCALE_MAX, NUMBER_SCALE_MIN, numberScaleFactor } from '@/domain/lucky-draw';

/** Thanh kéo cỡ số may mắn (trang chủ + /ket-qua), xem trước ngay cỡ số trên bảng vàng. */
export function NumberScaleField({ defaultValue }: { defaultValue: number }) {
  const [value, setValue] = useState(defaultValue);
  return (
    <div className="space-y-2">
      <label className="block">
        <span className="mb-1 flex items-baseline justify-between text-sm font-medium text-zinc-800">
          Cỡ số may mắn (trang chủ + trang Kết quả)
          <span className="font-semibold text-burgundy tabular-nums">{value}%</span>
        </span>
        <input
          type="range"
          name="numberScale"
          min={NUMBER_SCALE_MIN}
          max={NUMBER_SCALE_MAX}
          step={5}
          value={value}
          onChange={(e) => setValue(Number(e.target.value))}
          className="w-full accent-burgundy"
        />
        <span className="mt-1 block text-xs text-zinc-500">100% = cỡ cũ. Số to thì bảng vàng trên trang chủ hiện ít dòng hơn (vẫn cuộn được).</span>
      </label>
      <div
        className="flex items-center justify-center overflow-hidden rounded-lg bg-[#2a0705] py-3"
        style={{ '--lucky-num': numberScaleFactor(value) } as React.CSSProperties}
        aria-hidden
      >
        <span className="lucky-serial-home font-serif leading-none font-bold text-[#E8CB6A] lining-nums">0957</span>
      </div>
    </div>
  );
}
