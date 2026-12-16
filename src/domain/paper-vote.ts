/**
 * Phiếu giấy (admin quét QR phiếu bỏ thùng) — logic thuần, không import Next/Prisma.
 */
import { normalizeToken } from './token';

/** Người quét tự xóa / chuyển lớp phiếu giấy của chính mình trong khoảng này; quá hạn cần Super Admin. */
export const PAPER_EDIT_WINDOW_MS = 30 * 60_000;

/**
 * Lấy mã phiếu từ nội dung QR: link `…/v/<mã>` in trên phiếu (không xét tên miền — mã được kiểm tra
 * bằng HMAC ở server) hoặc mã 5 ký tự nhập tay. Không phải mã phiếu → null.
 */
export function extractTokenFromQr(text: string): string | null {
  const raw = text.trim();
  if (!raw) return null;
  const fromUrl = raw.match(/\/v\/([^/?#\s]+)\/?(?:[?#].*)?$/i);
  if (fromUrl) {
    try {
      return normalizeToken(decodeURIComponent(fromUrl[1]));
    } catch {
      return null;
    }
  }
  if (/^[a-z]+:\/\//i.test(raw)) return null; // link khác, không phải phiếu
  return normalizeToken(raw);
}

export type PaperScanDecision =
  /** Phiếu chưa dùng → ghi phiếu giấy mới. */
  | 'record'
  /** Đã bầu online cho lớp khác → phiếu giấy được ưu tiên, chuyển sang lớp đang quét. */
  | 'override_other'
  /** Đã bầu online cho đúng lớp đang quét → xác nhận bằng phiếu giấy (số phiếu không đổi). */
  | 'override_same'
  /** Đã ghi phiếu giấy cho lớp đang quét → không ghi lại. */
  | 'same'
  /** Đã ghi phiếu giấy cho lớp khác → chỉ báo, người quét tự sửa. */
  | 'other'
  | 'invalidated'
  | 'revoked'
  /** Token đã dùng nhưng không có lượt bầu (dữ liệu lạ) → không tự xử lý. */
  | 'inconsistent';

export interface PaperScanState {
  tokenStatus: 'ACTIVE' | 'USED' | 'REVOKED';
  vote: { status: 'VALID' | 'INVALIDATED'; source: 'ONLINE' | 'PAPER'; productId: string } | null;
}

/**
 * Quét phiếu giấy khi mã có thể đã được dùng. Mỗi phiếu chỉ tính cho 1 lớp; phiếu giấy bỏ thùng
 * được ưu tiên hơn lượt bầu online cùng mã. Hai lần quét giấy mâu thuẫn, lượt bầu đã bị hủy hoặc
 * phiếu vô hiệu thì không tự đổi.
 */
export function decidePaperScan(state: PaperScanState, targetProductId: string): PaperScanDecision {
  if (state.tokenStatus === 'REVOKED') return 'revoked';
  const v = state.vote;
  if (!v) return state.tokenStatus === 'ACTIVE' ? 'record' : 'inconsistent';
  if (v.status === 'INVALIDATED') return 'invalidated';
  const sameClass = v.productId === targetProductId;
  if (v.source === 'ONLINE') return sameClass ? 'override_same' : 'override_other';
  return sameClass ? 'same' : 'other';
}

export interface PaperEditTarget {
  source: 'ONLINE' | 'PAPER';
  recordedById: string | null;
  createdAt: Date;
}

/**
 * Admin được tự xóa / chuyển lớp (không cần mật khẩu) khi: phiếu giấy, do chính mình quét,
 * trong vòng 30 phút. Mọi trường hợp khác cần Super Admin + mật khẩu + lý do.
 */
export function canEditOwnPaperVote(vote: PaperEditTarget, userId: string, now: Date = new Date()): boolean {
  if (vote.source !== 'PAPER' || !vote.recordedById || vote.recordedById !== userId) return false;
  const age = now.getTime() - vote.createdAt.getTime();
  return age >= 0 && age <= PAPER_EDIT_WINDOW_MS;
}
