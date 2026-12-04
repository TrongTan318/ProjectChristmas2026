import { describe, expect, it } from 'vitest';
import { isPlayable, parseYouTubePlaying, pickIntroVideo } from '@/lib/video';

const yt = (id: string, isIntro = false) => ({ id, kind: 'YOUTUBE' as const, youtubeId: id, fileKey: null, isIntro });
const mp4 = (id: string, isIntro = false) => ({ id, kind: 'FILE' as const, youtubeId: null, fileKey: `videos/${id}.mp4`, isIntro });

describe('pickIntroVideo', () => {
  it('không có video giới thiệu → null (giữ khung Ảnh đẹp)', () => {
    expect(pickIntroVideo([yt('a'), mp4('b')])).toBeNull();
    expect(pickIntroVideo([])).toBeNull();
  });

  it('chọn video giới thiệu đầu tiên theo thứ tự', () => {
    expect(pickIntroVideo([yt('a'), yt('b', true), mp4('c', true)])?.id).toBe('b');
    expect(pickIntroVideo([mp4('c', true), yt('b', true)])?.id).toBe('c');
  });

  it('bỏ qua video giới thiệu không phát được', () => {
    const broken = { id: 'x', kind: 'YOUTUBE' as const, youtubeId: null, fileKey: null, isIntro: true };
    expect(pickIntroVideo([broken, yt('b', true)])?.id).toBe('b');
    expect(isPlayable(broken)).toBe(false);
    expect(isPlayable({ ...broken, kind: 'FILE' })).toBe(false);
  });
});

describe('parseYouTubePlaying', () => {
  const delivery = (info: object) => JSON.stringify({ event: 'infoDelivery', info, channel: 'widget' });

  it('đang phát / đang tải → true', () => {
    expect(parseYouTubePlaying(delivery({ playerState: 1, currentTime: 3.2 }))).toBe(true);
    expect(parseYouTubePlaying(delivery({ playerState: 3 }))).toBe(true);
    expect(parseYouTubePlaying(JSON.stringify({ event: 'onStateChange', info: 1 }))).toBe(true);
  });

  it('tạm dừng / hết video → false', () => {
    expect(parseYouTubePlaying(delivery({ playerState: 2 }))).toBe(false);
    expect(parseYouTubePlaying(delivery({ playerState: 0 }))).toBe(false);
    expect(parseYouTubePlaying({ event: 'onStateChange', info: 0 })).toBe(false);
  });

  it('tin nhắn không có trạng thái phát → null', () => {
    expect(parseYouTubePlaying(delivery({ currentTime: 10 }))).toBeNull();
    expect(parseYouTubePlaying(delivery({ playerState: -1 }))).toBeNull();
    expect(parseYouTubePlaying(delivery({ playerState: 5 }))).toBeNull();
    expect(parseYouTubePlaying(JSON.stringify({ event: 'initialDelivery', info: { playerState: 1 } }))).toBeNull();
    expect(parseYouTubePlaying(JSON.stringify({ event: 'infoDelivery', info: null }))).toBeNull();
  });

  it('dữ liệu lạ không làm lỗi', () => {
    for (const bad of ['không phải json', '{', '"chuỗi"', 'null', '123', null, undefined, 42, []]) {
      expect(parseYouTubePlaying(bad)).toBeNull();
    }
  });
});
