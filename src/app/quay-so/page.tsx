import type { Metadata } from 'next';
import { getCurrentAdmin } from '@/server/auth';
import { requireActiveContest } from '@/server/contest';
import { getLuckyDrawState } from '@/server/services/lucky-draw';
import { LuckyDrawClient } from './LuckyDrawClient';

export const metadata: Metadata = { title: 'Quay số may mắn', robots: { index: false } };

/**
 * Trang quay số may mắn (màn hình lớn, không có header/footer). Ai cũng xem được;
 * nút QUAY chỉ hiện với quản trị viên đã đăng nhập (Nginx bỏ microcache khi có cookie admin).
 */
export default async function LuckyDrawPage() {
  const contest = await requireActiveContest();
  const [state, admin] = await Promise.all([getLuckyDrawState(contest.id), getCurrentAdmin()]);
  return <LuckyDrawClient initial={state} canDraw={Boolean(admin)} contestName={contest.name} />;
}
