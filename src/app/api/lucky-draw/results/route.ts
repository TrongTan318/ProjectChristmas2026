import { NextResponse } from 'next/server';
import { requireActiveContest } from '@/server/contest';
import { getPublicLuckyResults } from '@/server/services/lucky-draw';

/** Kết quả quay số cho trang /ket-qua (rỗng khi admin tắt hiển thị); LuckyResults polling mỗi 10 giây. */
export async function GET() {
  const contest = await requireActiveContest();
  return NextResponse.json(await getPublicLuckyResults(contest.id), {
    headers: { 'Cache-Control': 'public, max-age=5, s-maxage=5' },
  });
}
