'use client';

import { useEffect, useState } from 'react';
import type { LuckyResults } from '@/server/services/lucky-draw';

const POLL_MS = 10_000;

/**
 * "Bảng vàng" kết quả quay số — màn hình ĐẦU TIÊN của trang chủ (trên Hero) khi admin bật `showOnHome`.
 * Dạng bảng trang trọng, theo thứ tự quay #1 → mới nhất; nhiều dòng thì thân bảng cuộn bên trong để
 * cả bảng gọn 1 màn hình. Tắt hoặc chưa quay số nào thì không hiện gì. Tự làm mới mỗi 10 giây.
 */
export function LuckyHomeShowcase({ initial, contestName }: { initial: LuckyResults; contestName: string }) {
  const [data, setData] = useState(initial);

  useEffect(() => {
    let stopped = false;
    const load = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch('/api/lucky-draw/results?place=home', { cache: 'no-store' });
        if (res.ok && !stopped) setData((await res.json()) as LuckyResults);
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

  if (!data.visible || data.items.length === 0) return null;

  const show = data.show ?? { prize: true, winner: true, status: true };
  const total = data.items.length;
  const claimed = data.items.filter((i) => i.claimed).length;

  return (
    <section
      className="snap-page relative overflow-hidden bg-museum"
      aria-labelledby="lucky-home-title"
      style={{ '--lucky-num': data.numberScale ?? 1 } as React.CSSProperties}
    >
      <div className="lucky-home-glow pointer-events-none absolute inset-0" aria-hidden />
      <div className="relative mx-auto flex w-full max-w-5xl flex-col items-center px-3 sm:px-6">
        <div className="lucky-board w-full">
          <div className="lucky-board-inner relative px-3 pt-5 pb-4 sm:px-10 sm:pt-8 sm:pb-7">
            <CornerFlourish className="top-2 left-2" />
            <CornerFlourish className="top-2 right-2 -scale-x-100" />
            <CornerFlourish className="bottom-2 left-2 -scale-y-100" />
            <CornerFlourish className="right-2 bottom-2 -scale-100" />

            <header className="text-center">
              <p className="text-[10px] font-semibold tracking-[0.3em] text-gold/85 uppercase sm:text-xs sm:tracking-[0.4em]">{contestName}</p>
              <h2
                id="lucky-home-title"
                className="lucky-title-gold mt-1.5 font-serif text-[1.7rem] leading-tight font-bold sm:mt-2 sm:text-5xl"
              >
                Kết quả quay số may mắn
              </h2>
              <div className="mt-2 flex items-center justify-center gap-3 text-gold sm:mt-3" aria-hidden>
                <span className="h-px w-14 bg-gradient-to-r from-transparent to-gold/80 sm:w-28" />
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 0l2.4 8.6L24 12l-9.6 3.4L12 24l-2.4-8.6L0 12l9.6-3.4z" />
                </svg>
                <span className="h-px w-14 bg-gradient-to-l from-transparent to-gold/80 sm:w-28" />
              </div>
            </header>

            <div className="lucky-table-wrap mt-3 overflow-y-auto sm:mt-5">
              <table className="lucky-table w-full border-collapse text-left">
                <caption className="sr-only">Danh sách số trúng giải, tên giải, chủ nhân và trạng thái nhận giải</caption>
                <thead>
                  <tr>
                    <th scope="col" className="hidden w-16 text-center sm:table-cell">STT</th>
                    <th scope="col" className="lucky-serial-home-col text-center">
                      <span className="sm:hidden">Số</span>
                      <span className="hidden sm:inline">Số may mắn</span>
                    </th>
                    {(show.prize || show.winner) && (
                      <th scope="col" className={show.prize ? '' : 'sm:hidden'}>
                        <span className="sm:hidden">{show.prize && show.winner ? 'Giải · Chủ nhân' : show.prize ? 'Giải thưởng' : 'Chủ nhân'}</span>
                        <span className="hidden sm:inline">Giải thưởng</span>
                      </th>
                    )}
                    {show.winner && <th scope="col" className="hidden sm:table-cell">Chủ nhân</th>}
                    {show.status && (
                      <th scope="col" className="w-12 text-center sm:w-48">
                        <span className="sm:hidden" aria-hidden>Nhận</span>
                        <span className="sr-only sm:not-sr-only">Trạng thái</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((r) => (
                    <tr key={r.id}>
                      <td className="hidden text-center font-serif text-lg text-ivory/60 tabular-nums lining-nums sm:table-cell">{r.ordinal}</td>
                      <td className="text-center">
                        <span className="block text-[10px] leading-none text-ivory/45 sm:hidden">#{r.ordinal}</span>
                        <Serial value={r.serial} />
                      </td>
                      {(show.prize || show.winner) && (
                        <td className={show.prize ? '' : 'sm:hidden'}>
                          {show.prize && (
                            <span className="block font-serif text-base font-semibold text-gold sm:text-xl">{r.prizeName || 'Giải may mắn'}</span>
                          )}
                          {show.winner && (
                            <span className={`block text-sm break-words sm:hidden ${r.winnerName ? 'text-ivory/90' : 'text-ivory/45 italic'}`}>
                              {r.winnerName || 'Đang chờ xác nhận'}
                            </span>
                          )}
                        </td>
                      )}
                      {show.winner && (
                        <td className={`hidden text-lg break-words sm:table-cell ${r.winnerName ? 'text-ivory' : 'text-ivory/45 italic'}`}>
                          {r.winnerName || 'Đang chờ xác nhận'}
                        </td>
                      )}
                      {show.status && (
                      <td className="text-center">
                        <span
                          className={`inline-flex items-center justify-center gap-1.5 rounded-full text-sm font-medium whitespace-nowrap sm:px-3 sm:py-1 ${
                            r.claimed ? 'text-emerald-200 sm:bg-emerald-900/50 sm:ring-1 sm:ring-emerald-400/30' : 'text-amber-200/90 sm:bg-amber-900/40 sm:ring-1 sm:ring-amber-400/25'
                          }`}
                          title={r.claimed ? 'Đã nhận giải' : 'Chưa nhận giải'}
                        >
                          <span aria-hidden className="text-base sm:text-sm">{r.claimed ? '✓' : '○'}</span>
                          <span className="sr-only sm:not-sr-only">{r.claimed ? 'Đã nhận giải' : 'Chưa nhận giải'}</span>
                        </span>
                      </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="mt-3 text-center text-xs text-ivory/55 sm:mt-4 sm:text-sm">
              {total} số trúng giải{show.status && ` · ${claimed}/${total} giải đã trao`}
            </p>
          </div>
        </div>

        <a href="#trien-lam-dau-trang" className="mt-3 text-sm text-ivory/55 transition-colors hover:text-gold-light sm:mt-5 sm:text-base">
          Cuộn xuống để xem triển lãm ↓
        </a>
      </div>
    </section>
  );
}

/**
 * Số seri: font serif có chữ số rộng hẹp khác nhau (tabular-nums không có tác dụng) → mỗi chữ số một ô
 * cố định độ rộng để các số thẳng cột, cùng kích thước.
 */
function Serial({ value }: { value: string }) {
  return (
    <span
      className="lucky-serial-home inline-flex font-serif leading-none font-bold text-gold-light lining-nums"
    >
      <span className="sr-only">{value}</span>
      {value.split('').map((d, i) => (
        <span key={i} className="inline-block w-[0.68em] text-center" aria-hidden>
          {d}
        </span>
      ))}
    </span>
  );
}

/** Hoa văn góc khung bảng vàng. */
function CornerFlourish({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      className={`pointer-events-none absolute size-7 text-gold/70 sm:size-10 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      aria-hidden
    >
      <path d="M2 22V2h20" />
      <path d="M7 16V7h9" />
      <path d="M2 2c8 2 12 6 14 14" opacity="0.7" />
      <circle cx="16.5" cy="16.5" r="1.6" fill="currentColor" stroke="none" />
    </svg>
  );
}
