'use client';

import { useState } from 'react';

/** Thanh kéo có hiện giá trị đang chọn (dùng trong form cài đặt quay số). */
export function RangeField({
  name,
  label,
  min,
  max,
  defaultValue,
  suffix = '',
  labels,
  hint,
}: {
  name: string;
  label: string;
  min: number;
  max: number;
  defaultValue: number;
  /** Đơn vị sau số, vd. " giây". */
  suffix?: string;
  /** Nhãn thay cho số: labels[value - min]. */
  labels?: readonly string[];
  hint?: string;
}) {
  const [value, setValue] = useState(defaultValue);
  return (
    <label className="block">
      <span className="mb-1 flex items-baseline justify-between text-sm font-medium text-zinc-800">
        {label}
        <span className="font-semibold text-burgundy tabular-nums">{labels?.[value - min] ?? `${value}${suffix}`}</span>
      </span>
      <input
        type="range"
        name={name}
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={(e) => setValue(Number(e.target.value))}
        className="w-full accent-burgundy"
      />
      {hint && <span className="mt-1 block text-xs text-zinc-500">{hint}</span>}
    </label>
  );
}
