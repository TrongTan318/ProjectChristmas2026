import 'server-only';
import { canUndoRevoke, decideRevokeScan, extractTokenFromQr, PAPER_EDIT_WINDOW_MS } from '@/domain/paper-vote';
import { formatSerial, hashToken } from '@/domain/token';
import { UserError } from '../action';
import { audit } from '../audit';
import { ForbiddenError } from '../auth';
import { invalidate } from '../cache';
import { prisma } from '../db';
import { env } from '../env';
import { signJwt, verifyJwt } from '../jwt';
import { productLabel } from './paper-votes';

/**
 * Chế độ "Phiếu hủy" ở trang Quét phiếu giấy: Super Admin nhập mật khẩu 1 lần → nhận "vé hủy" có chữ ký
 * (30 phút, gắn với tài khoản + lý do); mỗi phiếu quét bằng vé đó bị vô hiệu. Phiếu đã có lượt bầu hợp lệ
 * thì hủy luôn lượt bầu, cùng một transaction. Người hủy tự gỡ được trong 30 phút (`canUndoRevoke`).
 */

const GRANT_AUDIENCE = 'paper-revoke';
export const REVOKE_GRANT_TTL_SECONDS = PAPER_EDIT_WINDOW_MS / 1000;
/** Lý do ghi vào lượt bầu bị hủy theo phiếu (để biết lượt đó bị hủy do quét phiếu hủy). */
const voidReason = (reason: string) => `Phiếu hủy: ${reason}`;

export async function issueRevokeGrant(userId: string, reason: string): Promise<{ grant: string; expiresAt: string }> {
  const grant = await signJwt({ sub: userId, reason }, GRANT_AUDIENCE, REVOKE_GRANT_TTL_SECONDS);
  return { grant, expiresAt: new Date(Date.now() + REVOKE_GRANT_TTL_SECONDS * 1000).toISOString() };
}

/** Vé hủy hợp lệ, chưa hết hạn, đúng người đang đăng nhập → lý do hủy. */
export async function verifyRevokeGrant(grant: string, userId: string): Promise<string> {
  const payload = await verifyJwt<{ sub?: string; reason?: string }>(grant, GRANT_AUDIENCE);
  if (!payload || payload.sub !== userId || typeof payload.reason !== 'string' || !payload.reason) {
    throw new ForbiddenError('Chế độ hủy phiếu đã hết hạn. Nhập lại mật khẩu để bật lại.');
  }
  return payload.reason;
}

export interface RevokedTicket {
  tokenId: string;
  serial: string;
  at: string;
  reason: string;
  /** Lượt bầu bị hủy theo phiếu này: của lớp nào (null = phiếu chưa có lượt bầu hợp lệ). */
  voidedLabel: string | null;
  undoable: boolean;
}

export type RevokeScanResult =
  | ({ kind: 'revoked' } & RevokedTicket)
  | { kind: 'already_revoked'; serial: string; reason: string | null }
  | { kind: 'not_found' }
  | { kind: 'bad_qr' };

const ticketInclude = {
  vote: { include: { product: { select: { id: true, name: true, team: { select: { className: true, name: true } } } } } },
} as const;

/** Lượt bầu đã bị hủy cùng lúc với phiếu (cùng thời điểm, cùng người) → do quét phiếu hủy. */
function voidedBySameRevoke(
  token: { revokedAt: Date | null; revokedById: string | null },
  vote: { status: string; invalidatedAt: Date | null; invalidatedById: string | null } | null,
): boolean {
  return (
    !!vote &&
    vote.status === 'INVALIDATED' &&
    !!token.revokedAt &&
    vote.invalidatedAt?.getTime() === token.revokedAt.getTime() &&
    vote.invalidatedById === token.revokedById
  );
}

export async function revokeScannedTicket(contestId: string, userId: string, text: string, reason: string): Promise<RevokeScanResult> {
  const code = extractTokenFromQr(text);
  if (!code) return { kind: 'bad_qr' };
  const token = await prisma.voteToken.findUnique({ where: { tokenHash: hashToken(code, env().TOKEN_SECRET) }, include: ticketInclude });
  if (!token || token.deletedAt || token.contestId !== contestId) return { kind: 'not_found' };

  const vote = token.vote && !token.vote.deletedAt ? token.vote : null;
  const decision = decideRevokeScan({ tokenStatus: token.status, vote });
  if (decision === 'already_revoked') return { kind: 'already_revoked', serial: formatSerial(token.serial), reason: token.revokeReason };

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const locked = await tx.voteToken.updateMany({
      where: { id: token.id, status: token.status, deletedAt: null },
      data: { status: 'REVOKED', revokedAt: now, revokeReason: reason, revokedById: userId },
    });
    if (locked.count !== 1) throw new UserError('Phiếu này vừa thay đổi ở máy khác, quét lại để xem.');
    if (decision === 'revoke_and_void' && vote) {
      const voided = await tx.vote.updateMany({
        where: { id: vote.id, status: 'VALID', deletedAt: null },
        data: { status: 'INVALIDATED', invalidReason: voidReason(reason), invalidatedAt: now, invalidatedById: userId },
      });
      if (voided.count !== 1) throw new UserError('Lượt bầu của phiếu này vừa thay đổi ở máy khác, quét lại để xem.');
    }
  });

  const voidedLabel = decision === 'revoke_and_void' && vote ? productLabel(vote.product) : null;
  await audit({
    userId,
    action: 'token.revoke.scan',
    entityType: 'VoteToken',
    entityId: token.id,
    before: {
      serial: token.serial,
      status: token.status,
      vote: vote ? { id: vote.id, status: vote.status, source: vote.source, productId: vote.productId, product: productLabel(vote.product) } : null,
    },
    after: { serial: token.serial, status: 'REVOKED', reason, voidedVote: voidedLabel !== null },
  });
  invalidate('r:');
  return { kind: 'revoked', tokenId: token.id, serial: formatSerial(token.serial), at: now.toISOString(), reason, voidedLabel, undoable: true };
}

/** Gỡ hủy: phiếu về đúng trạng thái trước khi hủy (lượt bầu bị hủy theo thì khôi phục). */
export async function undoRevoke(contestId: string, userId: string, tokenId: string) {
  const token = await prisma.voteToken.findFirst({ where: { id: tokenId, contestId, deletedAt: null }, include: ticketInclude });
  if (!token) throw new UserError('Không tìm thấy phiếu này.');
  if (!canUndoRevoke(token, userId)) {
    throw new ForbiddenError('Chỉ gỡ được phiếu do chính bạn quét hủy trong 30 phút.');
  }
  const vote = token.vote && !token.vote.deletedAt ? token.vote : null;
  const restoreVote = voidedBySameRevoke(token, vote);

  await prisma.$transaction(async (tx) => {
    const reopened = await tx.voteToken.updateMany({
      where: { id: token.id, status: 'REVOKED', revokedById: userId, revokedAt: token.revokedAt },
      data: { status: vote ? 'USED' : 'ACTIVE', revokedAt: null, revokeReason: null, revokedById: null },
    });
    if (reopened.count !== 1) throw new UserError('Phiếu vừa thay đổi ở máy khác, vui lòng tải lại.');
    if (restoreVote && vote) {
      const restored = await tx.vote.updateMany({
        where: { id: vote.id, status: 'INVALIDATED', invalidatedAt: token.revokedAt },
        data: { status: 'VALID', invalidReason: null, invalidatedAt: null, invalidatedById: null },
      });
      if (restored.count !== 1) throw new UserError('Lượt bầu của phiếu vừa thay đổi ở máy khác, vui lòng tải lại.');
    }
  });

  const restoredLabel = restoreVote && vote ? productLabel(vote.product) : null;
  await audit({
    userId,
    action: 'token.revoke.undo',
    entityType: 'VoteToken',
    entityId: token.id,
    before: { serial: token.serial, status: 'REVOKED', reason: token.revokeReason, revokedAt: token.revokedAt?.toISOString() },
    after: { serial: token.serial, status: vote ? 'USED' : 'ACTIVE', restoredVote: restoredLabel },
  });
  invalidate('r:');
  return { serial: formatSerial(token.serial), restoredLabel };
}

/** Phiếu người này vừa quét hủy (mới nhất trước). */
export async function listMyRecentRevokes(contestId: string, userId: string, take = 30): Promise<RevokedTicket[]> {
  const rows = await prisma.voteToken.findMany({
    where: { contestId, deletedAt: null, status: 'REVOKED', revokedById: userId },
    orderBy: { revokedAt: 'desc' },
    take,
    include: ticketInclude,
  });
  const now = new Date();
  return rows.map((t) => {
    const vote = t.vote && !t.vote.deletedAt ? t.vote : null;
    return {
      tokenId: t.id,
      serial: formatSerial(t.serial),
      at: (t.revokedAt ?? now).toISOString(),
      reason: t.revokeReason ?? '',
      voidedLabel: voidedBySameRevoke(t, vote) && vote ? productLabel(vote.product) : null,
      undoable: canUndoRevoke(t, userId, now),
    };
  });
}
