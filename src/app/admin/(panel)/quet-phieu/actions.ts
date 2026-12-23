'use server';

import { revalidatePath } from 'next/cache';
import { z, ZodError } from 'zod';
import { UserError } from '@/server/action';
import { audit } from '@/server/audit';
import { ForbiddenError, getCurrentAdmin, isSuperAdmin, requireSuperAdminWithPassword } from '@/server/auth';
import { requireActiveContest } from '@/server/contest';
import { issueRevokeGrant, revokeScannedTicket, type RevokeScanResult, undoRevoke, verifyRevokeGrant } from '@/server/services/paper-revoke';
import { moveVote, type PaperScanResult, recordPaperVote, removeVote } from '@/server/services/paper-votes';

export type PaperActionResult<T> = { ok: true; data: T } | { ok: false; message: string };

const idSchema = z.string().trim().min(1).max(64);
const reasonSchema = z.string().trim().min(3, 'Nhập lý do (ít nhất 3 ký tự)').max(300);

async function run<T>(fn: () => Promise<T>): Promise<PaperActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    if (error instanceof ZodError) return { ok: false, message: error.issues.map((i) => i.message).join(' · ') };
    if (error instanceof UserError || error instanceof ForbiddenError) return { ok: false, message: error.message };
    console.error('[quet-phieu]', error);
    return { ok: false, message: 'Đã có lỗi xảy ra. Vui lòng thử lại.' };
  }
}

/** Chỉ Admin / Super Admin (tài khoản lớp bị từ chối — getCurrentAdmin không nhận TEAM). */
async function requireScanner() {
  const user = await getCurrentAdmin();
  if (!user) throw new ForbiddenError('Phiên đăng nhập quản trị đã hết, vui lòng đăng nhập lại.');
  return user;
}

/** Có mật khẩu → bắt buộc Super Admin + đúng mật khẩu + lý do; không có → chỉ tự sửa phiếu của mình trong 30 phút. */
async function elevation(password: string | undefined, reason: string | undefined) {
  if (!password) return { elevated: false, reason: null };
  await requireSuperAdminWithPassword(password);
  return { elevated: true, reason: reasonSchema.parse(reason ?? '') };
}

function done() {
  revalidatePath('/admin/quet-phieu');
  revalidatePath('/admin/votes');
}

export async function scanPaperVote(input: { productId: string; text: string }): Promise<PaperActionResult<PaperScanResult>> {
  return run(async () => {
    const user = await requireScanner();
    const contest = await requireActiveContest();
    const productId = idSchema.parse(input.productId);
    const text = z.string().max(500).parse(input.text);
    const result = await recordPaperVote(contest.id, user.id, productId, text);
    if (result.kind === 'recorded') done();
    return result;
  });
}

export async function deletePaperVote(input: { voteId: string; password?: string; reason?: string }) {
  return run(async () => {
    const user = await requireScanner();
    const contest = await requireActiveContest();
    const auth = await elevation(input.password, input.reason);
    const result = await removeVote(contest.id, user.id, idSchema.parse(input.voteId), auth);
    done();
    return result;
  });
}

export async function movePaperVote(input: { voteId: string; productId: string; password?: string; reason?: string }) {
  return run(async () => {
    const user = await requireScanner();
    const contest = await requireActiveContest();
    const auth = await elevation(input.password, input.reason);
    const result = await moveVote(contest.id, user.id, idSchema.parse(input.voteId), idSchema.parse(input.productId), auth);
    done();
    return result;
  });
}

/* ---------- Chế độ "Phiếu hủy" (chỉ Super Admin) ---------- */

async function requireRevoker() {
  const user = await requireScanner();
  if (!isSuperAdmin(user)) throw new ForbiddenError('Chỉ Super Admin được hủy phiếu.');
  return user;
}

/** Bật chế độ hủy: Super Admin + mật khẩu + lý do → vé hủy 30 phút. */
export async function startRevokeMode(input: { password: string; reason: string }) {
  return run(async () => {
    const user = await requireSuperAdminWithPassword(input.password);
    const contest = await requireActiveContest();
    const reason = reasonSchema.parse(input.reason);
    const grant = await issueRevokeGrant(user.id, reason);
    await audit({ userId: user.id, action: 'token.revoke.mode', entityType: 'Contest', entityId: contest.id, after: { reason, expiresAt: grant.expiresAt } });
    return grant;
  });
}

export async function scanRevokeTicket(input: { grant: string; text: string }): Promise<PaperActionResult<RevokeScanResult>> {
  return run(async () => {
    const user = await requireRevoker();
    const reason = await verifyRevokeGrant(z.string().max(2000).parse(input.grant), user.id);
    const contest = await requireActiveContest();
    const result = await revokeScannedTicket(contest.id, user.id, z.string().max(500).parse(input.text), reason);
    if (result.kind === 'revoked') done();
    return result;
  });
}

export async function undoRevokeTicket(input: { tokenId: string }) {
  return run(async () => {
    const user = await requireRevoker();
    const contest = await requireActiveContest();
    const result = await undoRevoke(contest.id, user.id, idSchema.parse(input.tokenId));
    done();
    return result;
  });
}
