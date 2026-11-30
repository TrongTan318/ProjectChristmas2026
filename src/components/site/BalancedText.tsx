'use client';

import { useLayoutEffect, useRef } from 'react';

/**
 * Đoạn chữ căn giữa tự cân độ dài các dòng (tránh dòng cuối chỉ 1–2 chữ). CSS `text-wrap: balance` chỉ chạy khi
 * đoạn ≤ 6 dòng (Chrome) nên điện thoại (7–10 dòng) không được cân → thu hẹp bề ngang tới mức hẹp nhất mà vẫn
 * GIỮ NGUYÊN số dòng (tìm nhị phân), rồi căn giữa. Giữ chỗ xuống dòng admin nhấn Enter (whitespace-pre-line ở className).
 * Không có JS vẫn hiển thị bình thường (chỉ không cân).
 */
export function BalancedText({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    let lastWidth = -1;

    const balance = () => {
      const width = parent.clientWidth;
      if (width === lastWidth) return; // chỉ tính lại khi khung đổi bề ngang
      lastWidth = width;
      el.style.maxWidth = '';
      const full = el.getBoundingClientRect().width;
      const height = el.getBoundingClientRect().height;
      const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 24;
      if (height < lineHeight * 1.5) return; // 1 dòng: không cần cân
      let lo = full * 0.4;
      let hi = full;
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        el.style.maxWidth = `${mid}px`;
        if (el.getBoundingClientRect().height > height + 1) lo = mid;
        else hi = mid;
      }
      el.style.maxWidth = `${Math.ceil(hi)}px`;
    };

    balance();
    const ro = new ResizeObserver(balance);
    ro.observe(parent);
    // Font web tải xong làm đổi bề rộng chữ → tính lại
    void document.fonts?.ready.then(() => {
      lastWidth = -1;
      balance();
    });
    return () => ro.disconnect();
  }, [text]);

  return (
    <p ref={ref} className={`mx-auto ${className ?? ''}`}>
      {text}
    </p>
  );
}
