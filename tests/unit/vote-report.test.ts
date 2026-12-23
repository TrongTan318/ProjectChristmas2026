import { describe, expect, it } from 'vitest';
import { formatDateTime } from '@/lib/format';
import { countTicketStates, describeVoteMethod, parseVoteFilters, summarizeVotes, ticketFacts, voteFilterQuery, type TicketInput } from '@/lib/vote-report';

describe('parseVoteFilters', () => {
  it('đọc đủ bộ lọc hợp lệ', () => {
    expect(parseVoteFilters({ product: 'p1', status: 'VALID', source: 'PAPER', suspicious: '1', serial: ' 0123 ' })).toEqual({
      productId: 'p1',
      status: 'VALID',
      source: 'PAPER',
      suspicious: true,
      serial: 123,
    });
  });
  it('bỏ qua giá trị lạ', () => {
    expect(parseVoteFilters({ status: 'USED', source: 'EMAIL', serial: '12a', product: '  ' })).toEqual({
      productId: undefined,
      status: undefined,
      source: undefined,
      suspicious: false,
      serial: undefined,
    });
  });
  it('giữ query string cho link xuất Excel / phân trang', () => {
    expect(voteFilterQuery({ product: 'p1', source: 'ONLINE', suspicious: '1', serial: '' }).toString()).toBe(
      'product=p1&source=ONLINE&suspicious=1',
    );
  });
});

describe('describeVoteMethod', () => {
  const at = new Date('2026-12-24T13:15:00Z');
  const base = { productId: 'A', recorderName: 'Minh', replacedOnlineProductId: null, replacedOnlineLabel: null, replacedOnlineAt: null };

  it('TC24: bầu online', () => {
    expect(describeVoteMethod({ ...base, source: 'ONLINE' })).toEqual({ method: 'Online', detail: 'Người bầu quét QR hoặc nhập mã trên website' });
  });
  it('TC25: phiếu giấy thường', () => {
    expect(describeVoteMethod({ ...base, source: 'PAPER' })).toEqual({
      method: 'Trực tiếp',
      detail: 'Admin quét QR / nhập mã tại trang Quét phiếu giấy',
    });
  });
  it('TC26: thay phiếu online lớp khác', () => {
    const r = describeVoteMethod({ ...base, source: 'PAPER', replacedOnlineProductId: 'B', replacedOnlineLabel: 'Lớp B', replacedOnlineAt: at });
    expect(r.method).toBe('Trực tiếp');
    expect(r.detail).toContain(`Thay phiếu online cho Lớp B lúc ${formatDateTime(at)}`);
  });
  it('TC27: xác nhận online cùng lớp', () => {
    const r = describeVoteMethod({ ...base, source: 'PAPER', replacedOnlineProductId: 'A', replacedOnlineLabel: 'Lớp A', replacedOnlineAt: at });
    expect(r.detail).toContain(`Đã bầu online cùng lớp lúc ${formatDateTime(at)}`);
  });
});

describe('summarizeVotes', () => {
  it('TC29: đếm phiếu hợp lệ theo lớp, giữ thứ tự, bỏ phiếu đã hủy', () => {
    const rows = summarizeVotes(
      ['A', 'B', 'C'],
      [
        { productId: 'A', status: 'VALID', source: 'ONLINE', replacedOnlineProductId: null },
        { productId: 'A', status: 'VALID', source: 'PAPER', replacedOnlineProductId: 'B' },
        { productId: 'A', status: 'VALID', source: 'PAPER', replacedOnlineProductId: null },
        { productId: 'B', status: 'INVALIDATED', source: 'ONLINE', replacedOnlineProductId: null },
        { productId: 'B', status: 'VALID', source: 'PAPER', replacedOnlineProductId: 'B' },
      ],
    );
    expect(rows).toEqual([
      { productId: 'A', online: 1, paper: 2, paperReplacedOnline: 1, total: 3 },
      { productId: 'B', online: 0, paper: 1, paperReplacedOnline: 1, total: 1 },
      { productId: 'C', online: 0, paper: 0, paperReplacedOnline: 0, total: 0 },
    ]);
  });
});

describe('ticketFacts (Excel toàn bộ phiếu)', () => {
  const t1 = new Date('2026-12-10T13:15:00Z');
  const t2 = new Date('2026-12-12T09:07:00Z');
  const vote = (over: Partial<NonNullable<TicketInput['vote']>>): NonNullable<TicketInput['vote']> => ({
    status: 'VALID',
    source: 'ONLINE',
    productId: 'A',
    createdAt: t1,
    recordedById: null,
    replacedOnlineProductId: null,
    replacedOnlineAt: null,
    ...over,
  });

  it('chưa dùng: không online, không quét admin', () => {
    expect(ticketFacts({ tokenStatus: 'ACTIVE', vote: null })).toEqual({ state: 'Chưa dùng', online: null, admin: null, countedProductId: null });
  });
  it('bầu online', () => {
    expect(ticketFacts({ tokenStatus: 'USED', vote: vote({}) })).toEqual({
      state: 'Đã bầu online',
      online: { productId: 'A', at: t1 },
      admin: null,
      countedProductId: 'A',
    });
  });
  it('quét ở admin', () => {
    const f = ticketFacts({ tokenStatus: 'USED', vote: vote({ source: 'PAPER', productId: 'B', recordedById: 'u1', createdAt: t2 }) });
    expect(f).toEqual({ state: 'Đã quét giấy', online: null, admin: { productId: 'B', recordedById: 'u1', at: t2 }, countedProductId: 'B' });
  });
  it('giấy thay online lớp khác: có cả 2 cột, tính cho lớp quét', () => {
    const f = ticketFacts({
      tokenStatus: 'USED',
      vote: vote({ source: 'PAPER', productId: 'A', recordedById: 'u1', createdAt: t2, replacedOnlineProductId: 'C', replacedOnlineAt: t1 }),
    });
    expect(f).toEqual({
      state: 'Giấy thay online lớp khác',
      online: { productId: 'C', at: t1 },
      admin: { productId: 'A', recordedById: 'u1', at: t2 },
      countedProductId: 'A',
    });
  });
  it('giấy xác nhận online cùng lớp', () => {
    const f = ticketFacts({
      tokenStatus: 'USED',
      vote: vote({ source: 'PAPER', productId: 'B', recordedById: 'u1', createdAt: t2, replacedOnlineProductId: 'B', replacedOnlineAt: t1 }),
    });
    expect(f.state).toBe('Giấy xác nhận online cùng lớp');
    expect(f.online?.productId).toBe('B');
    expect(f.admin?.productId).toBe('B');
  });
  it('lượt bầu đã hủy: vẫn biết từng bầu online, không tính lớp nào', () => {
    const f = ticketFacts({ tokenStatus: 'USED', vote: vote({ status: 'INVALIDATED' }) });
    expect(f).toMatchObject({ state: 'Lượt bầu đã hủy', online: { productId: 'A' }, countedProductId: null });
  });
  it('phiếu vô hiệu / dữ liệu lạ', () => {
    expect(ticketFacts({ tokenStatus: 'REVOKED', vote: null }).state).toBe('Phiếu vô hiệu');
    expect(ticketFacts({ tokenStatus: 'USED', vote: null }).state).toBe('Đã dùng, không có lượt bầu');
    // Phiếu vô hiệu coi như không tồn tại: kể cả còn lượt bầu hợp lệ cũng không tính cho lớp nào.
    expect(ticketFacts({ tokenStatus: 'REVOKED', vote: vote({}) })).toMatchObject({ state: 'Phiếu vô hiệu', countedProductId: null });
  });
  it('đếm theo tình trạng, giữ thứ tự, luôn có dòng Chưa dùng', () => {
    expect(countTicketStates(['Đã quét giấy', 'Đã bầu online', 'Đã quét giấy'])).toEqual([
      { state: 'Chưa dùng', count: 0 },
      { state: 'Đã bầu online', count: 1 },
      { state: 'Đã quét giấy', count: 2 },
    ]);
  });
});
