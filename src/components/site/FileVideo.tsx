'use client';

import { useEffect, useId } from 'react';
import { announceMedia } from '@/components/effects/media-events';

/** Video MP4 đã tải lên: đang phát thì tạm dừng nhạc nền, dừng / hết thì nhạc phát lại. */
export function FileVideo({ src, title }: { src: string; title: string }) {
  const mediaId = useId();
  // Rời trang khi video đang phát → báo dừng để nhạc nền không bị kẹt ở trạng thái tạm dừng.
  useEffect(() => () => announceMedia(mediaId, false), [mediaId]);
  return (
    <video
      controls
      preload="none"
      playsInline
      className="aspect-video w-full bg-ink"
      title={title}
      onPlay={() => announceMedia(mediaId, true)}
      onPause={() => announceMedia(mediaId, false)}
      onEnded={() => announceMedia(mediaId, false)}
    >
      <source src={src} type="video/mp4" />
    </video>
  );
}
