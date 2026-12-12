import { NextResponse } from 'next/server';
import { requireActiveContest } from '@/server/contest';
import { getLuckyDrawState } from '@/server/services/lucky-draw';

/** Trạng thái trang quay số (các số đã trúng + cài đặt hiệu ứng); trang /quay-so polling vài giây một lần. */
export async function GET() {
  const contest = await requireActiveContest();
  return NextResponse.json(await getLuckyDrawState(contest.id), {
    headers: { 'Cache-Control': 'no-store' },
  });
}
