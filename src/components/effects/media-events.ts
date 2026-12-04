/**
 * Video báo cho nhạc nền biết mình đang phát hay đã dừng (sự kiện trên window, chỉ chạy ở trình duyệt).
 * MusicPlayer tạm dừng nhạc khi có ít nhất một video đang phát, hết video thì phát lại.
 */
export const MEDIA_EVENT = 'hangda:media';

export interface MediaEventDetail {
  /** Mã riêng của từng video trên trang (useId). */
  id: string;
  playing: boolean;
}

export function announceMedia(id: string, playing: boolean) {
  window.dispatchEvent(new CustomEvent<MediaEventDetail>(MEDIA_EVENT, { detail: { id, playing } }));
}
