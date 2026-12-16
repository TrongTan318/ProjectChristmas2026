'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ChristmasGreeting } from '@/components/greeting/ChristmasGreeting';

export function GreetingPreview({ year }: { year: number }) {
  const [run, setRun] = useState(1);
  const [open, setOpen] = useState(true);
  return (
    <div className="space-y-4 p-6">
      <h1 className="text-xl font-semibold">Xem thử màn chào Giáng Sinh</h1>
      <p className="text-sm text-zinc-700">
        Đây là bản xem thử: khách chỉ thấy màn chào khi đang trong khung giờ đã đặt ở Cài đặt, mỗi phiên trình duyệt 1 lần.
      </p>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className="btn-glass rounded-full px-5 py-2 text-sm font-semibold"
          onClick={() => {
            setRun((n) => n + 1);
            setOpen(true);
          }}
        >
          Xem lại từ đầu
        </button>
        <Link href="/admin/settings#loi-chuc" className="self-center text-sm font-medium text-burgundy underline underline-offset-2">
          Về Cài đặt
        </Link>
      </div>
      {open && <ChristmasGreeting key={run} year={year} preview onClosed={() => setOpen(false)} />}
    </div>
  );
}
