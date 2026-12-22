import { describe, expect, it } from 'vitest';
import { canEditOwnPaperVote, canUndoRevoke, decidePaperScan, decideRevokeScan, extractTokenFromQr, PAPER_EDIT_WINDOW_MS, type PaperScanState } from '@/domain/paper-vote';

describe('decidePaperScan', () => {
  const vote = (source: 'ONLINE' | 'PAPER', productId: string, status: 'VALID' | 'INVALIDATED' = 'VALID') => ({ source, productId, status });
  const used = (v: PaperScanState['vote']): PaperScanState => ({ tokenStatus: 'USED', vote: v });

  it('TC01: phiếu chưa dùng → ghi mới', () => {
    expect(decidePaperScan({ tokenStatus: 'ACTIVE', vote: null }, 'A')).toBe('record');
  });
  it('TC02: đã bầu online cho lớp khác → phiếu giấy được ưu tiên', () => {
    expect(decidePaperScan(used(vote('ONLINE', 'B')), 'A')).toBe('override_other');
  });
  it('TC03: đã bầu online cùng lớp → xác nhận bằng phiếu giấy', () => {
    expect(decidePaperScan(used(vote('ONLINE', 'A')), 'A')).toBe('override_same');
  });
  it('TC04: đã quét giấy cùng lớp → không ghi lại', () => {
    expect(decidePaperScan(used(vote('PAPER', 'A')), 'A')).toBe('same');
  });
  it('TC05/TC14: đã quét giấy lớp khác → chỉ báo, không ghi đè', () => {
    expect(decidePaperScan(used(vote('PAPER', 'B')), 'A')).toBe('other');
  });
  it('TC06: lượt bầu đã hủy (online hay giấy) → không tự khôi phục', () => {
    expect(decidePaperScan(used(vote('ONLINE', 'B', 'INVALIDATED')), 'A')).toBe('invalidated');
    expect(decidePaperScan(used(vote('PAPER', 'A', 'INVALIDATED')), 'A')).toBe('invalidated');
  });
  it('TC07: phiếu vô hiệu → không tính, kể cả khi còn lượt bầu', () => {
    expect(decidePaperScan({ tokenStatus: 'REVOKED', vote: null }, 'A')).toBe('revoked');
    expect(decidePaperScan({ tokenStatus: 'REVOKED', vote: vote('ONLINE', 'B') }, 'A')).toBe('revoked');
  });
  it('token đã dùng mà không có lượt bầu → không tự xử lý', () => {
    expect(decidePaperScan({ tokenStatus: 'USED', vote: null }, 'A')).toBe('inconsistent');
  });
});

describe('extractTokenFromQr', () => {
  it('lấy mã từ link QR in trên phiếu', () => {
    expect(extractTokenFromQr('https://hangda.example.com/v/AB3K9')).toBe('AB3K9');
    expect(extractTokenFromQr('http://localhost:3000/v/ab3k9/')).toBe('AB3K9');
    expect(extractTokenFromQr('https://x.vn/v/AB3K9?utm=1')).toBe('AB3K9');
  });
  it('nhận mã nhập tay, sửa ký tự dễ nhầm', () => {
    expect(extractTokenFromQr(' ab3k9 ')).toBe('AB3K9');
    expect(extractTokenFromQr('0O1IL')).toBe('00111');
  });
  it('từ chối QR không phải phiếu', () => {
    expect(extractTokenFromQr('')).toBeNull();
    expect(extractTokenFromQr('https://example.com/trien-lam/abc')).toBeNull();
    expect(extractTokenFromQr('https://example.com/?code=AB3K9')).toBeNull();
    expect(extractTokenFromQr('https://example.com/v/TOOLONG1')).toBeNull();
    expect(extractTokenFromQr('https://example.com/v/%E0%A4%A')).toBeNull();
    expect(extractTokenFromQr('xin chào')).toBeNull();
  });
});

describe('canEditOwnPaperVote', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  const mine = { source: 'PAPER' as const, recordedById: 'u1', createdAt: new Date(now.getTime() - 5 * 60_000) };

  it('người quét tự sửa phiếu giấy của mình trong 30 phút', () => {
    expect(canEditOwnPaperVote(mine, 'u1', now)).toBe(true);
    expect(canEditOwnPaperVote({ ...mine, createdAt: new Date(now.getTime() - PAPER_EDIT_WINDOW_MS) }, 'u1', now)).toBe(true);
  });
  it('quá 30 phút thì không', () => {
    expect(canEditOwnPaperVote({ ...mine, createdAt: new Date(now.getTime() - PAPER_EDIT_WINDOW_MS - 1) }, 'u1', now)).toBe(false);
  });
  it('phiếu người khác quét thì không', () => {
    expect(canEditOwnPaperVote(mine, 'u2', now)).toBe(false);
    expect(canEditOwnPaperVote({ ...mine, recordedById: null }, 'u1', now)).toBe(false);
  });
  it('phiếu bầu online thì không', () => {
    expect(canEditOwnPaperVote({ ...mine, source: 'ONLINE' }, 'u1', now)).toBe(false);
  });
  it('thời điểm ghi ở tương lai (lệch giờ) thì không', () => {
    expect(canEditOwnPaperVote({ ...mine, createdAt: new Date(now.getTime() + 60_000) }, 'u1', now)).toBe(false);
  });
});

describe('decideRevokeScan (chế độ Phiếu hủy)', () => {
  const v = (status: 'VALID' | 'INVALIDATED') => ({ status, source: 'ONLINE' as const, productId: 'B' });
  it('phiếu chưa dùng → vô hiệu', () => {
    expect(decideRevokeScan({ tokenStatus: 'ACTIVE', vote: null })).toBe('revoke');
    expect(decideRevokeScan({ tokenStatus: 'USED', vote: null })).toBe('revoke');
  });
  it('đã bầu (online hay giấy) → hủy luôn lượt bầu', () => {
    expect(decideRevokeScan({ tokenStatus: 'USED', vote: v('VALID') })).toBe('revoke_and_void');
    expect(decideRevokeScan({ tokenStatus: 'USED', vote: { ...v('VALID'), source: 'PAPER' } })).toBe('revoke_and_void');
  });
  it('lượt bầu đã hủy từ trước → chỉ vô hiệu phiếu', () => {
    expect(decideRevokeScan({ tokenStatus: 'USED', vote: v('INVALIDATED') })).toBe('revoke_voided');
  });
  it('đã vô hiệu → không làm gì', () => {
    expect(decideRevokeScan({ tokenStatus: 'REVOKED', vote: null })).toBe('already_revoked');
  });
});

describe('canUndoRevoke', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  const mine = { status: 'REVOKED' as const, revokedById: 'u1', revokedAt: new Date(now.getTime() - 10 * 60_000) };
  it('người hủy tự gỡ trong 30 phút', () => {
    expect(canUndoRevoke(mine, 'u1', now)).toBe(true);
  });
  it('quá 30 phút, người khác, hủy theo dải seri (không có người hủy) → không', () => {
    expect(canUndoRevoke({ ...mine, revokedAt: new Date(now.getTime() - PAPER_EDIT_WINDOW_MS - 1) }, 'u1', now)).toBe(false);
    expect(canUndoRevoke(mine, 'u2', now)).toBe(false);
    expect(canUndoRevoke({ ...mine, revokedById: null }, 'u1', now)).toBe(false);
  });
  it('phiếu không ở trạng thái vô hiệu → không', () => {
    expect(canUndoRevoke({ ...mine, status: 'USED' }, 'u1', now)).toBe(false);
  });
});
