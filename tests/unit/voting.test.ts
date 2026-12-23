import { describe, expect, it } from 'vitest';
import { getVotingState, pickFeatured, rank, stateToError, tokenTotals, voteRedirectPath } from '@/domain/voting';
import { parseYoutubeId } from '@/lib/media';
import { fromLocalInput, slugify, toLocalInput } from '@/lib/format';

const start = new Date('2026-12-20T11:00:00Z');
const end = new Date('2026-12-27T14:00:00Z');

describe('getVotingState', () => {
  it('LOCKED luôn thắng khung giờ', () => {
    expect(getVotingState({ votingStatus: 'LOCKED', votingStartAt: start, votingEndAt: end }, new Date('2026-12-22T00:00:00Z'))).toBe('LOCKED');
  });
  it('trước giờ mở → NOT_STARTED', () => {
    expect(getVotingState({ votingStatus: 'OPEN', votingStartAt: start, votingEndAt: end }, new Date('2026-12-19T00:00:00Z'))).toBe('NOT_STARTED');
  });
  it('trong khung giờ → OPEN', () => {
    expect(getVotingState({ votingStatus: 'OPEN', votingStartAt: start, votingEndAt: end }, new Date('2026-12-22T00:00:00Z'))).toBe('OPEN');
  });
  it('sau giờ đóng (token hết hạn) → ENDED', () => {
    expect(getVotingState({ votingStatus: 'OPEN', votingStartAt: start, votingEndAt: end }, new Date('2026-12-28T00:00:00Z'))).toBe('ENDED');
  });
  it('không đặt khung giờ → chỉ phụ thuộc trạng thái', () => {
    expect(getVotingState({ votingStatus: 'OPEN', votingStartAt: null, votingEndAt: null })).toBe('OPEN');
  });
  it('map trạng thái sang mã lỗi', () => {
    expect(stateToError('OPEN')).toBeNull();
    expect(stateToError('ENDED')).toBe('VOTING_ENDED');
  });
});

describe('voteRedirectPath (nhập mã từ popup ở trang tác phẩm)', () => {
  it('id sản phẩm hợp lệ → chọn sẵn tác phẩm', () => {
    expect(voteRedirectPath('cmi5x2k0a0001abcd1234efgh')).toBe('/binh-chon?chon=cmi5x2k0a0001abcd1234efgh');
  });
  it('không có / rỗng / sai kiểu → trang bình chọn thường', () => {
    expect(voteRedirectPath(null)).toBe('/binh-chon');
    expect(voteRedirectPath('')).toBe('/binh-chon');
    expect(voteRedirectPath(123)).toBe('/binh-chon');
  });
  it('chặn chuỗi lạ có thể làm sai URL / chuyển hướng ra ngoài', () => {
    for (const bad of ['https://evil.example', '//evil.example', 'abc&x=1', '../admin', 'cmi5x2k0a0001abcd1234efgh?x=1', 'CMI5X2K0A0001ABCD1234EFGH', 'a'.repeat(41), 'short']) {
      expect(voteRedirectPath(bad)).toBe('/binh-chon');
    }
  });
});

describe('rank', () => {
  it('đồng phiếu đồng hạng, hạng kế tiếp nhảy cóc', () => {
    const r = rank([{ id: 'a', votes: 5 }, { id: 'b', votes: 9 }, { id: 'c', votes: 5 }, { id: 'd', votes: 1 }]);
    expect(r.map((x) => [x.id, x.rank])).toEqual([['b', 1], ['a', 2], ['c', 2], ['d', 4]]);
    expect(r.reduce((s, x) => s + x.percent, 0)).toBeCloseTo(100);
  });
  it('không có phiếu → 0%', () => {
    expect(rank([{ votes: 0 }])[0]!.percent).toBe(0);
  });
  it('bằng phiếu: nhiều lượt xem đứng trên nhưng vẫn đồng hạng', () => {
    const r = rank([
      { id: 'a', votes: 95, views: 150 },
      { id: 'b', votes: 120, views: 300 },
      { id: 'c', votes: 95, views: 410 },
      { id: 'd', votes: 80, views: 500 },
    ]);
    expect(r.map((x) => [x.id, x.rank])).toEqual([['b', 1], ['c', 2], ['a', 2], ['d', 4]]);
  });
  it('lượt xem không bao giờ vượt phiếu', () => {
    const r = rank([{ id: 'a', votes: 10, views: 0 }, { id: 'b', votes: 9, views: 100000 }]);
    expect(r.map((x) => [x.id, x.rank])).toEqual([['a', 1], ['b', 2]]);
  });
  it('bằng cả phiếu lẫn lượt xem: giữ thứ tự ban đầu', () => {
    const r = rank([{ id: 'x', votes: 3, views: 7 }, { id: 'y', votes: 3, views: 7 }, { id: 'z', votes: 3, views: 7 }]);
    expect(r.map((x) => [x.id, x.rank])).toEqual([['x', 1], ['y', 1], ['z', 1]]);
  });
  it('cùng thứ tự với pickFeatured (mục được bình chọn nhiều nhất)', () => {
    const items = [
      { id: 'a', votes: 5, views: 1 },
      { id: 'b', votes: 7, views: 0 },
      { id: 'c', votes: 5, views: 9 },
      { id: 'd', votes: 5, views: 4 },
    ];
    expect(rank(items).slice(0, 3).map((x) => x.id)).toEqual(pickFeatured(items).map((x) => x.id));
  });
});

describe('pickFeatured', () => {
  it('lấy 3 sản phẩm nhiều phiếu nhất, bằng phiếu thì xét lượt xem', () => {
    const r = pickFeatured([
      { id: 'a', votes: 5, views: 10 },
      { id: 'b', votes: 9, views: 1 },
      { id: 'c', votes: 5, views: 40 },
      { id: 'd', votes: 2, views: 999 },
      { id: 'e', votes: 1, views: 0 },
    ]);
    expect(r.map((x) => x.id)).toEqual(['b', 'c', 'a']);
  });
  it('bỏ qua sản phẩm 0 phiếu; chưa có phiếu nào → rỗng', () => {
    expect(pickFeatured([{ id: 'a', votes: 1, views: 0 }, { id: 'b', votes: 0, views: 50 }]).map((x) => x.id)).toEqual(['a']);
    expect(pickFeatured([{ votes: 0, views: 100 }])).toEqual([]);
  });
});

describe('tiện ích', () => {
  it('parseYoutubeId nhận nhiều dạng link', () => {
    expect(parseYoutubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1')).toBe('dQw4w9WgXcQ');
    expect(parseYoutubeId('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYoutubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYoutubeId('https://evil.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseYoutubeId('javascript:alert(1)')).toBeNull();
  });
  it('slugify bỏ dấu tiếng Việt', () => {
    expect(slugify('Hang Đá Bêlem — Đêm Thánh!')).toBe('hang-da-belem-dem-thanh');
  });
  it('chuyển đổi giờ Việt Nam', () => {
    const d = fromLocalInput('2026-12-24T19:30');
    expect(d?.toISOString()).toBe('2026-12-24T12:30:00.000Z');
    expect(toLocalInput(d)).toBe('2026-12-24T19:30');
  });
});

describe('tokenTotals (phiếu vô hiệu không tồn tại trong kết quả)', () => {
  it('tổng số phiếu = đã dùng + còn lại, không tính phiếu vô hiệu', () => {
    expect(tokenTotals({ ACTIVE: 900, USED: 540, REVOKED: 60 })).toEqual({ issued: 1440, used: 540, remaining: 900 });
  });
  it('thiếu nhóm nào coi như 0', () => {
    expect(tokenTotals({ REVOKED: 5 })).toEqual({ issued: 0, used: 0, remaining: 0 });
    expect(tokenTotals({})).toEqual({ issued: 0, used: 0, remaining: 0 });
  });
});
