'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { btn } from '@/components/admin/ui';
import { MAX_AUDIO_BYTES } from '@/lib/limits';
import { removeLuckySound } from './actions';

/** Tải / nghe thử / gỡ một tệp nhạc của trang quay số. */
export function SoundField({
  kind,
  label,
  hint,
  url,
}: {
  kind: 'suspense' | 'celebrate';
  label: string;
  hint: string;
  url: string | null;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState('');

  const upload = (file: File) => {
    setError('');
    if (file.size > MAX_AUDIO_BYTES) return setError(`Tệp vượt quá ${MAX_AUDIO_BYTES / 1024 / 1024}MB.`);
    // XHR để hiển thị % tiến độ (fetch chưa hỗ trợ upload progress).
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/admin/lucky-draw/sound?kind=${kind}`);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => e.lengthComputable && setStatus(`Đang tải: ${Math.round((e.loaded / e.total) * 100)}%`);
    xhr.onload = () => {
      setStatus(null);
      if (xhr.status < 300) return router.refresh();
      try {
        setError(JSON.parse(xhr.responseText).error);
      } catch {
        setError('Tải lên thất bại.');
      }
    };
    xhr.onerror = () => {
      setStatus(null);
      setError('Mất kết nối.');
    };
    setStatus('Đang tải: 0%');
    xhr.send(file);
  };

  return (
    <div className="rounded-lg border border-zinc-200 p-4">
      <p className="font-medium text-zinc-900">{label}</p>
      <p className="mt-0.5 text-xs text-zinc-500">{hint}</p>
      {url ? (
        <audio controls preload="none" src={url} className="mt-3 w-full" />
      ) : (
        <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">Chưa tải nhạc — đang dùng âm thanh tự tạo.</p>
      )}
      <div className="mt-3 flex flex-wrap items-start gap-2">
        <label className={`${btn.secondary} cursor-pointer ${status ? 'pointer-events-none opacity-60' : ''}`}>
          {status ?? (url ? '⬆ Thay nhạc khác' : '⬆ Tải nhạc lên')}
          <input
            type="file"
            accept="audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,.mp3,.m4a,.ogg"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) upload(file);
            }}
          />
        </label>
        {url && (
          <ActionForm action={removeLuckySound} confirmMessage="Gỡ nhạc này và dùng âm thanh tự tạo?">
            <input type="hidden" name="kind" value={kind} />
            <SubmitButton variant="ghost">Gỡ nhạc</SubmitButton>
          </ActionForm>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}
