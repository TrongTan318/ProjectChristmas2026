'use server';

import { revalidatePath } from 'next/cache';
import { z, ZodError } from 'zod';
import { UserError } from '@/server/action';
import { ForbiddenError, getCurrentAdmin, requireSuperAdminWithPassword } from '@/server/auth';
import { requireActiveContest } from '@/server/contest';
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
