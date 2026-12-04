'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { announceMedia } from '@/components/effects/media-events';
import { parseYouTubePlaying } from '@/lib/video';

const YT_ORIGIN = 'https://www.youtube-nocookie.com';
/** Gửi lời "bắt tay" cho trình phát tối đa ~10 giây (500ms/lần) tới khi nó trả lời. */
const HANDSHAKE_TRIES = 20;

/**
 * Chỉ tải iframe YouTube khi người dùng bấm phát: tiết kiệm ~1MB cho mỗi video.
 * Đang phát thì tạm dừng nhạc nền; tạm dừng / hết video thì nhạc phát lại (trạng thái lấy qua postMessage,
 * `enablejsapi=1`, không cần tải thư viện YouTube).
 */
export function YouTubeFacade({ videoId, title }: { videoId: string; title: string }) {
  const [playing, setPlaying] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const mediaId = useId();

  useEffect(() => {
    if (!playing) return;
    // Bấm phát (autoplay=1) → coi như đang phát ngay; trạng thái thật cập nhật khi trình phát trả lời.
    announceMedia(mediaId, true);
    let heard = false;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== YT_ORIGIN || e.source !== iframeRef.current?.contentWindow) return;
      heard = true;
      const state = parseYouTubePlaying(e.data);
      if (state !== null) announceMedia(mediaId, state);
    };
    window.addEventListener('message', onMessage);
    let tries = 0;
    const timer = window.setInterval(() => {
      if (heard || ++tries > HANDSHAKE_TRIES) return window.clearInterval(timer);
      iframeRef.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: mediaId, channel: 'widget' }), YT_ORIGIN);
    }, 500);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('message', onMessage);
      announceMedia(mediaId, false);
    };
  }, [playing, mediaId]);

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-ink">
      {playing ? (
        <iframe
          ref={iframeRef}
          src={`${YT_ORIGIN}/embed/${videoId}?autoplay=1&rel=0&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`}
          title={title}
          allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
          // YouTube bắt buộc biết trang nhúng (thiếu → "Lỗi 153"); chỉ gửi tên miền, không gửi đường dẫn.
          // Đặt trên iframe để đúng cả khi server lỡ thêm header Referrer-Policy chặt hơn.
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
          className="absolute inset-0 h-full w-full"
        />
      ) : (
        <button
          type="button"
          onClick={() => setPlaying(true)}
          className="group absolute inset-0 h-full w-full"
          aria-label={`Phát video: ${title}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover opacity-80 transition-opacity group-hover:opacity-100"
          />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="glass glass-green flex h-20 w-20 items-center justify-center rounded-full shadow-2xl group-hover:scale-110">
              <svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <path d="M8 5v14l11-7z" />
              </svg>
            </span>
          </span>
        </button>
      )}
    </div>
  );
}
