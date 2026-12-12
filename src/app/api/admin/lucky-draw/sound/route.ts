import { NextResponse, type NextRequest } from 'next/server';
import { audit } from '@/server/audit';
import { AudioUploadError, receiveAudio } from '@/server/audio-upload';
import { getCurrentAdmin } from '@/server/auth';
import { requireActiveContest } from '@/server/contest';
import { isSameOrigin } from '@/server/request';
import { removeByKey } from '@/server/storage';
import {
  getLuckyDrawSettings,
  LUCKY_SOUND_DIR,
  saveLuckyDrawSettings,
} from '@/server/services/lucky-draw';

/** Upload nhạc hồi hộp (`kind=suspense`) hoặc nhạc chúc mừng (`kind=celebrate`) cho trang quay số. */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: 'Yêu cầu không hợp lệ.' }, { status: 403 });
  const user = await getCurrentAdmin();
  if (!user) return NextResponse.json({ error: 'Phiên đăng nhập đã hết hạn.' }, { status: 401 });
  const kind = request.nextUrl.searchParams.get('kind');
  if (kind !== 'suspense' && kind !== 'celebrate') return NextResponse.json({ error: 'Loại nhạc không hợp lệ.' }, { status: 400 });
  const contest = await requireActiveContest();

  let key: string;
  let size: number;
  try {
    ({ key, size } = await receiveAudio(request, LUCKY_SOUND_DIR));
  } catch (error) {
    if (error instanceof AudioUploadError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }

  const settings = await getLuckyDrawSettings(contest.id);
  const field = kind === 'suspense' ? 'suspenseKey' : 'celebrateKey';
  const old = settings[field];
  await saveLuckyDrawSettings(contest.id, { ...settings, [field]: key });
  if (old) await removeByKey(old);
  await audit({ userId: user.id, action: 'luckydraw.sound', entityType: 'Setting', before: { [field]: old }, after: { [field]: key, size } });
  return NextResponse.json({ key });
}
