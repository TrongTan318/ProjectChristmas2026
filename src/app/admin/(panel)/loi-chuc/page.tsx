import type { Metadata } from 'next';
import { requireAdmin } from '@/server/auth';
import { requireActiveContest } from '@/server/contest';
import { GreetingPreview } from './GreetingPreview';

export const metadata: Metadata = { title: 'Xem thử màn chào Giáng Sinh' };

/** Xem thử màn chào Giáng Sinh bất cứ lúc nào (chỉ quản trị viên; không ghi nhớ "đã xem"). */
export default async function GreetingPreviewPage() {
  await requireAdmin();
  const contest = await requireActiveContest();
  return <GreetingPreview year={contest.year} />;
}
