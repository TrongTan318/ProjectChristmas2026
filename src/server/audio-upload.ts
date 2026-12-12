import 'server-only';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { open, rename, rm } from 'node:fs/promises';
import { MAX_AUDIO_BYTES } from '@/lib/limits';
import { ensureDirFor, resolveKey } from './storage';

/** Lỗi upload hiển thị được cho người dùng. */
export class AudioUploadError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Nhận diện định dạng âm thanh qua chữ ký đầu tệp (không tin đuôi tệp/Content-Type). */
export function detectAudio(h: Buffer): 'mp3' | 'm4a' | 'ogg' | null {
  if (h.toString('ascii', 0, 3) === 'ID3') return 'mp3';
  if (h[0] === 0xff && (h[1] & 0xe0) === 0xe0) return 'mp3'; // MPEG frame sync
  if (h.toString('ascii', 4, 8) === 'ftyp') return 'm4a';
  if (h.toString('ascii', 0, 4) === 'OggS') return 'ogg';
  return null;
}

/**
 * Ghi body request (nội dung tệp nhạc) thẳng xuống đĩa ở `<dir>/<uuid>.<ext>`, kiểm tra dung lượng
 * và chữ ký tệp. Trả về khóa lưu trữ; lỗi → AudioUploadError (đã xóa tệp tạm).
 */
export async function receiveAudio(request: Request, dir: string): Promise<{ key: string; size: number }> {
  const tooLarge = `Tệp nhạc vượt quá ${MAX_AUDIO_BYTES / 1024 / 1024}MB.`;
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_AUDIO_BYTES) throw new AudioUploadError(tooLarge, 413);
  if (!request.body) throw new AudioUploadError('Không có dữ liệu.', 400);

  const id = randomUUID();
  const tmp = resolveKey(`${dir}/${id}.upload`);
  await ensureDirFor(tmp);

  let size = 0;
  try {
    const out = createWriteStream(tmp);
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_AUDIO_BYTES) {
        await reader.cancel();
        throw new Error('too-large');
      }
      if (!out.write(value)) await new Promise<void>((r) => out.once('drain', () => r()));
    }
    await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())));

    const fh = await open(tmp, 'r');
    const header = Buffer.alloc(12);
    await fh.read(header, 0, 12, 0);
    await fh.close();
    const ext = detectAudio(header);
    if (!ext) throw new Error('not-audio');
    const key = `${dir}/${id}.${ext}`;
    await rename(tmp, resolveKey(key));
    return { key, size };
  } catch (error) {
    await rm(tmp, { force: true });
    const msg = error instanceof Error && error.message === 'too-large' ? tooLarge : 'Tệp không phải nhạc MP3/M4A/OGG hợp lệ.';
    throw new AudioUploadError(msg, 400);
  }
}
