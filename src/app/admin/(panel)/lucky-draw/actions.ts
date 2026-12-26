'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from '@/lib/action';
import { bool, int, runAction, str } from '@/server/action';
import { audit } from '@/server/audit';
import { requireAdmin, requireSuperAdminWithPassword } from '@/server/auth';
import { requireActiveContest } from '@/server/contest';
import {
  deleteLuckyDraw,
  LUCKY_RESULTS_PLACES,
  getLuckyDrawSettings,
  luckyDrawSettingsSchema,
  resetLuckyDraws,
  saveLuckyDrawSettings,
  setLuckyTestMode,
  updateLuckyWinner,
} from '@/server/services/lucky-draw';
import { removeByKey } from '@/server/storage';

function done() {
  revalidatePath('/admin/lucky-draw');
  revalidatePath('/quay-so');
  revalidatePath('/ket-qua');
  revalidatePath('/');
}

/** Tốc độ quay, âm lượng, pháo hoa, tiêu đề. Nhạc giữ nguyên (đổi ở phần tải nhạc). */
export async function updateLuckyDrawSettings(_prev: ActionState, form: FormData) {
  return runAction(async () => {
    const user = await requireAdmin();
    const contest = await requireActiveContest();
    const before = await getLuckyDrawSettings(contest.id);
    const next = luckyDrawSettingsSchema.parse({
      ...before,
      title: str(form, 'title'),
      spinSeconds: int(form, 'spinSeconds', before.spinSeconds),
      flipSpeed: int(form, 'flipSpeed', before.flipSpeed),
      volume: int(form, 'volume', before.volume),
      fireworks: bool(form, 'fireworks'),
      numberScale: int(form, 'numberScale', before.numberScale),
      showPrize: bool(form, 'showPrize'),
      showWinner: bool(form, 'showWinner'),
      showStatus: bool(form, 'showStatus'),
    });
    await saveLuckyDrawSettings(contest.id, next);
    await audit({ userId: user.id, action: 'luckydraw.settings', entityType: 'Setting', before, after: next });
    done();
    return 'Đã lưu. Trang quay số áp dụng từ lần quay kế tiếp.';
  });
}

/** Gỡ nhạc đã tải lên → trang quay số dùng âm thanh tự tạo. */
export async function removeLuckySound(_prev: ActionState, form: FormData) {
  return runAction(async () => {
    const user = await requireAdmin();
    const contest = await requireActiveContest();
    const kind = z.enum(['suspense', 'celebrate']).parse(str(form, 'kind'));
    const settings = await getLuckyDrawSettings(contest.id);
    const field = kind === 'suspense' ? 'suspenseKey' : 'celebrateKey';
    const old = settings[field];
    if (!old) return 'Đang dùng âm thanh tự tạo.';
    await saveLuckyDrawSettings(contest.id, { ...settings, [field]: '' });
    await removeByKey(old);
    await audit({ userId: user.id, action: 'luckydraw.sound.remove', entityType: 'Setting', before: { [field]: old }, after: { [field]: '' } });
    done();
    return 'Đã gỡ nhạc, trang quay số dùng âm thanh tự tạo.';
  });
}

/** Xóa toàn bộ kết quả để quay lại từ đầu: Super Admin + mật khẩu + lý do; danh sách cũ lưu ở nhật ký. */
export async function resetLuckyDrawResults(_prev: ActionState, form: FormData) {
  return runAction(async () => {
    const user = await requireSuperAdminWithPassword(form.get('password'));
    const contest = await requireActiveContest();
    const reason = z.string().trim().min(3, 'Nhập lý do (ít nhất 3 ký tự)').max(300).parse(str(form, 'reason'));
    const count = await resetLuckyDraws(contest.id, user.id, reason);
    done();
    return `Đã xóa ${count} kết quả. Tất cả các số được quay lại từ đầu.`;
  });
}

/** Bật / tắt kết quả quay số ở trang chủ hoặc trang /ket-qua (mỗi nơi riêng). */
export async function setLuckyResultsVisible(_prev: ActionState, form: FormData) {
  return runAction(async () => {
    const user = await requireAdmin();
    const contest = await requireActiveContest();
    const place = z.enum(LUCKY_RESULTS_PLACES).parse(str(form, 'place') || 'results');
    const field = place === 'home' ? 'showOnHome' : 'showOnResults';
    const before = await getLuckyDrawSettings(contest.id);
    const show = str(form, 'show') === '1';
    await saveLuckyDrawSettings(contest.id, { ...before, [field]: show });
    await audit({
      userId: user.id,
      action: `luckydraw.${place}.${show ? 'show' : 'hide'}`,
      entityType: 'Setting',
      before: { [field]: before[field] },
      after: { [field]: show },
    });
    done();
    const where = place === 'home' ? 'trang chủ' : 'trang Kết quả';
    return show ? `Đã HIỆN kết quả quay số trên ${where}.` : `Đã ẨN kết quả quay số khỏi ${where}.`;
  });
}

/** Lưu tên giải thưởng, chủ nhân, trạng thái nhận giải của một số trúng. */
export async function saveLuckyWinner(_prev: ActionState, form: FormData) {
  return runAction(async () => {
    const user = await requireAdmin();
    const contest = await requireActiveContest();
    await updateLuckyWinner(contest.id, user.id, {
      id: str(form, 'id'),
      prizeName: str(form, 'prizeName'),
      winnerName: str(form, 'winnerName'),
      claimed: bool(form, 'claimed'),
    });
    done();
    return 'Đã lưu.';
  });
}

/** Bật / tắt chế độ quay thử; tắt thì các kết quả quay thử bị xóa. */
export async function setLuckyTestModeAction(_prev: ActionState, form: FormData) {
  return runAction(async () => {
    const user = await requireAdmin();
    const contest = await requireActiveContest();
    const on = str(form, 'on') === '1';
    const removed = await setLuckyTestMode(contest.id, user.id, on);
    done();
    return on
      ? 'Đã BẬT chế độ quay thử. Các lượt quay từ giờ là quay thử.'
      : `Đã TẮT chế độ quay thử, xóa ${removed} kết quả quay thử. Từ giờ quay là kết quả thật.`;
  });
}

/** Xóa một kết quả thật: Super Admin + mật khẩu + lý do; số trở lại lồng quay. */
export async function deleteLuckyResult(_prev: ActionState, form: FormData) {
  return runAction(async () => {
    const user = await requireSuperAdminWithPassword(form.get('password'));
    const contest = await requireActiveContest();
    const reason = z.string().trim().min(3, 'Nhập lý do (ít nhất 3 ký tự)').max(300).parse(str(form, 'reason'));
    const serial = await deleteLuckyDraw(contest.id, user.id, str(form, 'id'), 'real', reason);
    done();
    return `Đã xóa kết quả số ${serial}, số này trở lại lồng quay.`;
  });
}

/** Xóa một lượt quay thử (admin, không cần mật khẩu). */
export async function deleteLuckyTestResult(_prev: ActionState, form: FormData) {
  return runAction(async () => {
    const user = await requireAdmin();
    const contest = await requireActiveContest();
    const serial = await deleteLuckyDraw(contest.id, user.id, str(form, 'id'), 'test', null);
    done();
    return `Đã xóa lượt quay thử số ${serial}.`;
  });
}
