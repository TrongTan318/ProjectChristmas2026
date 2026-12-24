'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CHRISTMAS_VERSES, CHRISTMAS_WISHES } from '@/lib/christmas-wishes';
import { mountGreeting } from './scene';
import './greeting.css';

const GLINTS = Array.from({ length: 14 }, (_, i) => `g${i + 1}`);

/** Trang xếp vừa khít 1 màn hình: nút nổi sẽ che dòng thông tin ở đáy nên không hiện nút ở đây. */
const NO_REOPEN_PATHS = ['/vat-pham-ca-nhan'];

interface Props {
  year: number;
  /** Xem thử (trang admin): luôn hiện, không ghi nhớ "đã xem". */
  preview?: boolean;
  /** Gọi sau khi khách rời màn chào. */
  onClosed?: () => void;
}

/**
 * Màn chào Giáng Sinh: lớp phủ toàn màn hình tự hiện 1 lần mỗi phiên trình duyệt (sessionStorage);
 * sau đó khách mở lại bao nhiêu lần cũng được bằng nút "Lời chúc" ở góc dưới bên phải.
 * Server quyết định có gắn component này hay không (theo giờ Việt Nam, cài đặt ở /admin/settings).
 */
export function ChristmasGreeting({ year, preview = false, onClosed }: Props) {
  const storageKey = `xmas-greeting-${year}`;
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const enterRef = useRef<HTMLButtonElement>(null);
  const reopenRef = useRef<HTMLButtonElement>(null);
  /** Khách tự mở lại bằng nút: lúc đóng thì trả tiêu điểm bàn phím về nút. */
  const reopenedRef = useRef(false);
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;

  // Quyết định hiện ở trình duyệt (sessionStorage chỉ có ở client) để HTML server giống nhau cho mọi người.
  useEffect(() => {
    if (!preview) {
      try {
        if (sessionStorage.getItem(storageKey)) return;
        sessionStorage.setItem(storageKey, '1');
      } catch {
        // Trình duyệt chặn sessionStorage: vẫn hiện.
      }
    }
    setOpen(true);
  }, [preview, storageKey]);

  useEffect(() => {
    if (!open) return;
    const root = rootRef.current;
    if (!root) return;
    const html = document.documentElement;
    const prevOverflow = html.style.overflow;
    html.style.overflow = 'hidden';
    const raf = requestAnimationFrame(() => setShown(true));
    let closing = 0;
    const dismiss = () => {
      if (closing) return;
      setShown(false);
      closing = window.setTimeout(() => {
        setOpen(false);
        onClosedRef.current?.();
      }, 450);
    };
    enterRef.current?.addEventListener('click', dismiss);
    const unmount = mountGreeting(root, { wishes: CHRISTMAS_WISHES, verses: CHRISTMAS_VERSES, onDismiss: dismiss });
    const enter = enterRef.current;
    return () => {
      cancelAnimationFrame(raf);
      enter?.removeEventListener('click', dismiss);
      unmount();
      html.style.overflow = prevOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (open || !reopenedRef.current) return;
    reopenedRef.current = false;
    reopenRef.current?.focus({ preventScroll: true });
  }, [open]);

  if (!open) {
    if (preview || NO_REOPEN_PATHS.includes(pathname)) return null;
    return (
      <button
        type="button"
        ref={reopenRef}
        onClick={() => {
          reopenedRef.current = true;
          setOpen(true);
        }}
        aria-haspopup="dialog"
        aria-label="Xem lại lời chúc Giáng Sinh"
        // Dưới header (z-50) để không đè menu; đối diện nút nhạc ở góc trái.
        className="glass glass-green !fixed right-3 bottom-4 z-[45] flex h-14 items-center gap-1 rounded-full px-3 text-[15px] font-semibold whitespace-nowrap sm:right-4 sm:gap-2 sm:px-5 sm:text-base"
      >
        <span aria-hidden className="text-gold-light">
          ✦
        </span>
        <span>
          Lời chúc<span className="hidden sm:inline"> Giáng Sinh</span>
        </span>
      </button>
    );
  }

  return (
    <div ref={rootRef} className={`xg${shown ? ' on' : ''}`} role="dialog" aria-modal="true" aria-label="Lời chúc Giáng Sinh">
      <canvas data-g="cv" className="xg-cv" aria-hidden="true" />
      <button type="button" data-g="hit" className="hit" aria-label="Mở lời chúc Giáng Sinh" />
      <button type="button" data-g="bubble" className="bubble">
        <b>✦</b> Nhấp vào đây để thấy sự bất ngờ nhé
      </button>
      <button type="button" ref={enterRef} className="enter">
        Vào trang web
      </button>
      <div data-g="modal" className="modal" role="dialog" aria-modal="true" aria-labelledby="xg-title">
        <div data-g="gift" className="gift">
          <button type="button" data-g="close" className="x" aria-label="Đóng lời chúc">
            ✕
          </button>
          <div data-g="card" className="card">
            <h2 id="xg-title">Mừng Chúa Giáng Sinh</h2>
            <p className="intro">
              Hội thi Hang đá Giáng Sinh {year} sắp khép lại. Đêm nay, cùng Giáo xứ Bình Thới, chúng ta đón mừng Chúa Hài Đồng giáng sinh.
            </p>
            <p data-g="wish" className="wish" />
            <div className="orn" aria-hidden="true" />
            <p data-g="verse" className="verse" />
            <p data-g="ref" className="ref" />
            <div className="acts">
              <button type="button" data-g="more" className="more">
                Xem lời chúc khác
              </button>
            </div>
          </div>
          <svg data-g="art" className="art" aria-hidden="true" />
          <canvas data-g="dust" className="dust" aria-hidden="true" />
          {GLINTS.map((g) => (
            <span key={g} className={`glint ${g}`} aria-hidden="true">
              <i />
            </span>
          ))}
          <div className="embpos" aria-hidden="true">
            <div data-g="embfly" className="embfly">
              <span className="rays" />
              <svg data-g="rose" className="emb-rose" viewBox="0 0 88 88" />
            </div>
          </div>
        </div>
      </div>
      <svg className="meas" width="0" height="0" aria-hidden="true">
        <g data-g="meas" />
      </svg>
    </div>
  );
}
