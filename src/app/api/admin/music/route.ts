import { NextResponse, type NextRequest } from 'next/server';
import { audit } from '@/server/audit';
import { AudioUploadError, receiveAudio } from '@/server/audio-upload';
import { getCurrentAdmin } from '@/server/auth';
import { invalidatePublic } from '@/server/cache';
import { requireActiveContest } from '@/server/contest';
import { prisma } from '@/server/db';
import { isSameOrigin } from '@/server/request';

/** Upload nhạc nền: body là nội dung tệp (stream thẳng xuống đĩa). Tên bài ở query `title`. */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: 'Yêu cầu không hợp lệ.' }, { status: 403 });
  const user = await getCurrentAdmin();
  if (!user) return NextResponse.json({ error: 'Phiên đăng nhập đã hết hạn.' }, { status: 401 });
  const contest = await requireActiveContest();

  let key: string;
  let size: number;
  try {
    ({ key, size } = await receiveAudio(request, 'music'));
  } catch (error) {
    if (error instanceof AudioUploadError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }

  const title = (request.nextUrl.searchParams.get('title') ?? '').trim().slice(0, 200) || 'Nhạc Giáng Sinh';
  const count = await prisma.musicTrack.count({ where: { contestId: contest.id, deletedAt: null } });
  const track = await prisma.musicTrack.create({
    data: { contestId: contest.id, title, fileKey: key, sizeBytes: size, sortOrder: count },
  });
  await audit({ userId: user.id, action: 'music.upload', entityType: 'MusicTrack', entityId: track.id, after: { key, size, title } });
  invalidatePublic();
  return NextResponse.json({ id: track.id });
}
