import { NextResponse } from 'next/server';
import { UserError } from '@/server/action';
import { getCurrentAdmin } from '@/server/auth';
import { requireActiveContest } from '@/server/contest';
import { isSameOrigin } from '@/server/request';
import { drawLuckyNumber } from '@/server/services/lucky-draw';

/** Bốc một số may mắn. Chỉ quản trị viên (tài khoản lớp bị từ chối); số do server chọn. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: 'Yêu cầu không hợp lệ.' }, { status: 403 });
  const user = await getCurrentAdmin();
  if (!user) return NextResponse.json({ error: 'Cần đăng nhập quản trị để quay số.' }, { status: 401 });
  const contest = await requireActiveContest();
  try {
    return NextResponse.json(await drawLuckyNumber(contest.id, user.id), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof UserError) return NextResponse.json({ error: error.message }, { status: 409 });
    console.error('[lucky-draw]', error);
    return NextResponse.json({ error: 'Đã có lỗi xảy ra. Vui lòng thử lại.' }, { status: 500 });
  }
}
