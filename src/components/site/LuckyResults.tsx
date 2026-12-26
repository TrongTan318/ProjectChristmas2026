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
  const show = data.show ?? { prize: true, winner: true, status: true };

  return (
    <section
      className="mt-20"
      aria-labelledby="ket-qua-quay-so"
      style={{ '--lucky-num': data.numberScale ?? 1 } as React.CSSProperties}
    >
      <h3 id="ket-qua-quay-so" className="mb-2 text-center font-serif text-2xl text-gold-light sm:text-3xl">
        Kết quả quay số may mắn
      </h3>
      <p className="mb-8 text-center text-ivory/60">
        {data.items.length > 0 ? `${data.items.length} số may mắn đã được quay` : 'Chưa quay số nào — mời bạn chờ chương trình quay số.'}
      </p>
      {data.items.length > 0 && (
        <ol className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          {data.items.map((r) => (
            <li
              key={r.id}
              className={`lucky-card flex flex-col items-center rounded-xl border border-gold/20 bg-ink-soft/80 px-2 py-3 text-center sm:px-3 sm:py-4`}
            >
              <div className="text-xs leading-none text-ivory/50">#{r.ordinal}</div>
              <div className="lucky-serial-card mt-1.5 font-serif leading-none font-bold text-gold-light tabular-nums lining-nums">
                {r.serial}
              </div>
              {show.prize && (
                <p className="mt-2 w-full truncate text-xs font-semibold tracking-wide text-gold uppercase sm:text-sm">
                  {r.prizeName || 'Giải may mắn'}
                </p>
              )}
              {show.winner && (
                <p
                  className={`mt-0.5 line-clamp-2 w-full text-sm leading-snug break-words sm:text-base ${r.winnerName ? 'text-ivory' : 'text-ivory/50 italic'}`}
                >
                  {r.winnerName || 'Đang chờ xác nhận'}
                </p>
              )}
              {show.status && (
                <div className="mt-auto pt-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium sm:text-sm ${
                      r.claimed ? 'bg-emerald-900/60 text-emerald-200' : 'bg-amber-900/50 text-amber-200'
                    }`}
                  >
                    {r.claimed ? '✓ Đã nhận giải' : '○ Chưa nhận giải'}
                  </span>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
