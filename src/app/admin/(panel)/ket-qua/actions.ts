'use server';

import { revalidatePath } from 'next/cache';
import { DEFAULT_RESULT_STATS, parseResultStats } from '@/domain/result-stats';
import type { ActionState } from '@/lib/action';
import { runAction, str, UserError } from '@/server/action';
import { audit } from '@/server/audit';
import { requireSuperAdminWithPassword } from '@/server/auth';
import { invalidate } from '@/server/cache';
import { requireActiveContest } from '@/server/contest';
import { getResultStatsConfig, RESULT_STATS_KEY, saveResultStatsConfig } from '@/server/result-stats';

/** Lưu các ô số trên /ket-qua (hoặc khôi phục 4 ô mặc định). Super Admin + mật khẩu, có audit. */
export async function updateResultStats(_prev: ActionState, form: FormData) {
  return runAction(async () => {
    const user = await requireSuperAdminWithPassword(form.get('password'));
    const contest = await requireActiveContest();
    const reset = str(form, 'intent') === 'reset';
    let next;
    if (reset) next = [...DEFAULT_RESULT_STATS];
    else {
      let raw: unknown;
      try {
        raw = JSON.parse(str(form, 'stats') || 'null');
      } catch {
        throw new UserError('Dữ liệu ô số không hợp lệ');
      }
      const parsed = parseResultStats(raw);
      if (!parsed.ok) throw new UserError(parsed.error);
      next = parsed.stats;
    }
    const before = await getResultStatsConfig(contest.id);
    await saveResultStatsConfig(contest.id, next);
    await audit({
      userId: user.id,
      action: reset ? 'results.stats.reset' : 'results.stats.update',
      entityType: 'Setting',
      entityId: RESULT_STATS_KEY,
      before,
      after: next,
    });
    invalidate('r:');
    revalidatePath('/admin/ket-qua');
    revalidatePath('/ket-qua');
    return reset ? 'Đã khôi phục 4 ô mặc định.' : 'Đã lưu các ô số trên trang Kết quả.';
  });
}
