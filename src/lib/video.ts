/** Video của sản phẩm — logic thuần, dùng chung cho trang công khai và test. */

export interface VideoLike {
  kind: 'YOUTUBE' | 'FILE';
  youtubeId: string | null;
  fileKey: string | null;
  isIntro: boolean;
}

/** Video có thể phát: YouTube phải có id, MP4 phải có tệp. */
export function isPlayable(v: VideoLike): boolean {
  return v.kind === 'YOUTUBE' ? !!v.youtubeId : !!v.fileKey;
}

/**
 * Video giới thiệu hiện ở đầu trang chi tiết lớp (thay khung Ảnh đẹp): video đầu tiên được đánh dấu
 * giới thiệu và phát được, theo thứ tự đã sắp (sortOrder). Không có → null.
 */
export function pickIntroVideo<T extends VideoLike>(videos: T[]): T | null {
  return videos.find((v) => v.isIntro && isPlayable(v)) ?? null;
}

/**
 * Đọc tin nhắn trình phát YouTube gửi về trang (postMessage, cần `enablejsapi=1`).
 * Trả `true` khi đang phát / đang tải giữa chừng, `false` khi tạm dừng / hết video,
 * `null` khi tin nhắn không nói gì về trạng thái phát (chưa bắt đầu, thời gian, âm lượng…).
 * Mã trạng thái của YouTube: -1 chưa bắt đầu, 0 hết, 1 đang phát, 2 tạm dừng, 3 đang tải, 5 đã nạp.
 */
export function parseYouTubePlaying(data: unknown): boolean | null {
  let msg: unknown = data;
  if (typeof data === 'string') {
    try {
      msg = JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (!msg || typeof msg !== 'object') return null;
  const { event, info } = msg as { event?: unknown; info?: unknown };
  let state: unknown = null;
  if (event === 'onStateChange') state = info;
  else if (event === 'infoDelivery' && info && typeof info === 'object') state = (info as { playerState?: unknown }).playerState;
  if (state === 1 || state === 3) return true;
  if (state === 0 || state === 2) return false;
  return null;
}
