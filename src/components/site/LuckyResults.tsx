'use client';

import { useEffect, useState } from 'react';
import type { LuckyResults as Results } from '@/server/services/lucky-draw';

const POLL_MS = 10_000;

/**
 * Mục "Kết quả quay số may mắn" trên trang Kết quả: số trúng, tên giải, chủ nhân, đã nhận hay chưa.
 * Admin bật/tắt ở /admin/lucky-draw; tắt thì không hiện gì. Tự làm mới mỗi 10 giây.
 */
export function LuckyResults({ initial }: { initial: Results }) {
  const [data, setData] = useState(initial);

  useEffect(() => {
    let stopped = false;
    const load = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch('/api/lucky-draw/results', { cache: 'no-store' });
        if (res.ok && !stopped) setData(await res.json());
      } catch {
        // mạng lỗi: giữ dữ liệu cũ
      }
    };
    const timer = setInterval(load, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);

  if (!data.visible) return null;

  return (
    <section className="mt-20" aria-labelledby="ket-qua-quay-so">
      <h3 id="ket-qua-quay-so" className="mb-2 text-center font-serif text-2xl text-gold-light sm:text-3xl">
        Kết quả quay số may mắn
      </h3>
      <p className="mb-8 text-center text-ivory/60">
        {data.items.length > 0 ? `${data.items.length} số may mắn đã được quay` : 'Chưa quay số nào — mời bạn chờ chương trình quay số.'}
      </p>
      {data.items.length > 0 && (
        <ol className="grid gap-3 sm:grid-cols-2">
          {data.items.map((r) => (
            <li
              key={r.id}
              className="flex items-center gap-4 rounded-xl border border-gold/20 bg-ink-soft/80 p-4 sm:p-5"
            >
              <div className="shrink-0 text-center">
                <div className="text-xs text-ivory/50">#{r.ordinal}</div>
                <div className="font-serif text-3xl font-bold text-gold-light tabular-nums lining-nums sm:text-4xl">{r.serial}</div>
              </div>
              <div className="min-w-0 flex-1 border-l border-gold/15 pl-4">
                <p className="text-sm font-semibold tracking-wide text-gold uppercase">{r.prizeName || 'Giải may mắn'}</p>
                <p className={`mt-0.5 text-lg break-words ${r.winnerName ? 'text-ivory' : 'text-ivory/50 italic'}`}>
                  {r.winnerName || 'Đang chờ xác nhận chủ nhân'}
                </p>
                <span
                  className={`mt-2 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-sm font-medium ${
                    r.claimed ? 'bg-emerald-900/60 text-emerald-200' : 'bg-amber-900/50 text-amber-200'
                  }`}
                >
                  {r.claimed ? '✓ Đã nhận giải' : '○ Chưa nhận giải'}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
