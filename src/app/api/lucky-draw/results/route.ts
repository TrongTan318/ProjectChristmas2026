import { NextResponse } from 'next/server';
import { requireActiveContest } from '@/server/contest';
import { getPublicLuckyResults } from '@/server/services/lucky-draw';

/**
 * Kết quả quay số công khai (rỗng khi admin tắt hiển thị ở nơi đó); polling mỗi 10 giây.
 * `?place=home` cho trang chủ, mặc định là trang /ket-qua.
 */
export async function GET(request: Request) {
  const contest = await requireActiveContest();
  const place = new URL(request.url).searchParams.get('place') === 'home' ? 'home' : 'results';
  return NextResponse.json(await getPublicLuckyResults(contest.id, place), {
    headers: { 'Cache-Control': 'public, max-age=5, s-maxage=5' },
  });
}
