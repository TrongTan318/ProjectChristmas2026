'use client';

import { useEffect, useState } from 'react';
import { btn } from '@/components/admin/ui';
import { cameraHelp, type CameraBrowser, detectCameraBrowser } from '@/lib/camera-help';

const CHOICES: { value: CameraBrowser; label: string }[] = [
  { value: 'android-chrome', label: 'Chrome (Android)' },
  { value: 'android-samsung', label: 'Samsung Internet' },
  { value: 'android-google', label: 'Ứng dụng Google (Android)' },
  { value: 'ios-safari', label: 'Safari (iPhone/iPad)' },
  { value: 'ios-chrome', label: 'Chrome (iPhone/iPad)' },
  { value: 'ios-google', label: 'Ứng dụng Google (iPhone/iPad)' },
  { value: 'desktop-chrome', label: 'Chrome (máy tính)' },
  { value: 'desktop-edge', label: 'Edge (máy tính)' },
  { value: 'mac-safari', label: 'Safari (Mac)' },
  { value: 'firefox', label: 'Firefox' },
  { value: 'other', label: 'Trình duyệt khác' },
];

/**
 * Camera bị chặn: web không tự mở được màn hình cài đặt quyền của trình duyệt (chrome://… bị chặn,
 * iOS không cho web mở app Cài đặt) → hiện các bước đúng với trình duyệt đang dùng + nút thử lại.
 */
export function CameraHelp({ onRetry }: { onRetry: () => void }) {
  const [browser, setBrowser] = useState<CameraBrowser>('other');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setBrowser(detectCameraBrowser(navigator.userAgent, navigator.maxTouchPoints > 1));
  }, []);

  const help = cameraHelp(browser);

  const copy = async () => {
    if (!help.settingsUrl) return;
    try {
      await navigator.clipboard.writeText(help.settingsUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt('Sao chép đường dẫn này rồi dán vào thanh địa chỉ:', help.settingsUrl);
    }
  };

  return (
    <div className="mt-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-amber-950" role="alert">
      <p className="text-base font-bold">📷 Camera đang bị chặn cho trang này</p>
      <p className="mt-1 text-sm">
        Trình duyệt không cho trang web tự mở phần cài đặt. Làm theo các bước dưới đây cho{' '}
        <b>{help.browser}</b>:
      </p>
      <ol className="mt-3 space-y-2">
        {help.steps.map((s, i) => (
          <li key={i} className="flex gap-3 text-base">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-amber-400 text-sm font-bold text-amber-950">{i + 1}</span>
            <span className="pt-0.5">{s}</span>
          </li>
        ))}
      </ol>

      {help.settingsUrl && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-white/70 p-2">
          <code className="min-w-0 flex-1 truncate px-1 text-sm">{help.settingsUrl}</code>
          <button type="button" onClick={() => void copy()} className={`${btn.secondary} min-h-10`}>
            {copied ? '✓ Đã sao chép' : 'Sao chép đường dẫn'}
          </button>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" onClick={onRetry} className={`${btn.primary} min-h-12 flex-1 text-base`}>
          🔄 Thử lại camera
        </button>
        {help.reload && (
          <button type="button" onClick={() => window.location.reload()} className={`${btn.secondary} min-h-12 flex-1 text-base`}>
            Tải lại trang
          </button>
        )}
      </div>

      <label className="mt-4 block text-sm">
        Không phải trình duyệt này?{' '}
        <select
          value={browser}
          onChange={(e) => setBrowser(e.target.value as CameraBrowser)}
          className="mt-1 rounded-lg border border-amber-300 bg-white px-2 py-1.5 text-sm sm:mt-0"
        >
          {CHOICES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
