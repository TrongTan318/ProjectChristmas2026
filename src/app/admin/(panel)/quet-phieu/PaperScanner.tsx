'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, btn, Card } from '@/components/admin/ui';
import { formatDateTime } from '@/lib/format';
import type { PaperScanResult, ScannedVote } from '@/server/services/paper-votes';
import { deletePaperVote, movePaperVote, scanPaperVote } from './actions';
import { CameraHelp } from './CameraHelp';

interface Target {
  id: string;
  label: string;
  paperCount: number;
}

const STORAGE_KEY = 'paperScan.productId';
/** Cùng một QR còn trước camera: bỏ qua trong khoảng này để không gửi lặp. */
const SAME_CODE_COOLDOWN_MS = 4000;
const SCAN_INTERVAL_MS = 180;
/** Ảnh camera thu nhỏ trước khi đưa cho jsQR (nhanh hơn trên điện thoại yếu). */
const DECODE_MAX_WIDTH = 720;

type Detector = { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> };
type DetectorCtor = {
  new (opts: { formats: string[] }): Detector;
  getSupportedFormats?: () => Promise<string[]>;
};

type Feedback =
  | { tone: 'ok' | 'replace' | 'info' | 'warn' | 'error'; title: string; detail?: string; vote?: ScannedVote }
  | null;

export function PaperScanner({ targets, recent, superAdmin }: { targets: Target[]; recent: ScannedVote[]; superAdmin: boolean }) {
  const router = useRouter();
  const [productId, setProductId] = useState('');
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState('');
  /** Quyền camera đang bị chặn → hiện hướng dẫn mở quyền theo trình duyệt. */
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [manual, setManual] = useState('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number>(0);
  const busyRef = useRef(false);
  const lastRef = useRef({ text: '', at: 0 });
  const productRef = useRef('');
  const audioRef = useRef<AudioContext | null>(null);

  // Nhớ lớp đang chọn trên máy này (quét nhiều đợt không phải chọn lại).
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && targets.some((t) => t.id === saved)) setProductId(saved);
  }, [targets]);
  useEffect(() => {
    productRef.current = productId;
    if (productId) localStorage.setItem(STORAGE_KEY, productId);
  }, [productId]);

  const current = targets.find((t) => t.id === productId);

  /** ok: 1 tiếng cao · replace (thay phiếu online): 2 tiếng lên giọng · bad: 1 tiếng trầm. */
  const beep = useCallback((sound: boolean | 'replace') => {
    const kind = sound === 'replace' ? 'replace' : sound ? 'ok' : 'bad';
    try {
      const ctx = audioRef.current;
      if (ctx) {
        const notes = kind === 'replace' ? [660, 990] : kind === 'ok' ? [1046] : [220];
        const len = kind === 'bad' ? 0.35 : 0.15;
        notes.forEach((freq, i) => {
          const at = ctx.currentTime + i * 0.18;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.frequency.value = freq;
          osc.type = kind === 'bad' ? 'square' : kind === 'replace' ? 'triangle' : 'sine';
          gain.gain.setValueAtTime(0.18, at);
          gain.gain.exponentialRampToValueAtTime(0.001, at + len);
          osc.connect(gain).connect(ctx.destination);
          osc.start(at);
          osc.stop(at + len);
        });
      }
      navigator.vibrate?.(kind === 'ok' ? 60 : kind === 'replace' ? [60, 60, 60, 60, 160] : [80, 60, 80]);
    } catch {
      // không có âm thanh cũng không sao
    }
  }, []);

  const submit = useCallback(
    async (text: string) => {
      const pid = productRef.current;
      if (!pid) {
        setFeedback({ tone: 'warn', title: 'Chưa chọn lớp', detail: 'Chọn lớp của thùng phiếu đang kiểm trước khi quét.' });
        beep(false);
        return;
      }
      busyRef.current = true;
      setBusy(true);
      try {
        const res = await scanPaperVote({ productId: pid, text });
        if (!res.ok) {
          setFeedback({ tone: 'error', title: 'Không ghi được', detail: res.message });
          beep(false);
          return;
        }
        const fb = describe(res.data);
        setFeedback(fb);
        beep(fb?.tone === 'replace' ? 'replace' : fb?.tone === 'ok');
        if (res.data.kind === 'recorded' || res.data.kind === 'replaced') router.refresh();
      } catch {
        setFeedback({ tone: 'error', title: 'Mất kết nối', detail: 'Kiểm tra mạng rồi quét lại phiếu này.' });
        beep(false);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [beep, router],
  );

  const stopCamera = useCallback(() => {
    window.clearTimeout(timerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError('');
    setBlocked(false);
    if (!audioRef.current) {
      try {
        audioRef.current = new AudioContext();
      } catch {
        audioRef.current = null;
      }
    }
    void audioRef.current?.resume();
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Trình duyệt không mở được camera. Camera chỉ hoạt động khi trang mở bằng HTTPS (hoặc localhost).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();
      setCameraOn(true);

      // Bộ đọc QR có sẵn của trình duyệt (Chrome Android…) nếu có; không thì jsQR (iPhone, Firefox…).
      let detector: Detector | null = null;
      const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
      if (Ctor) {
        try {
          const formats = (await Ctor.getSupportedFormats?.()) ?? ['qr_code'];
          if (formats.includes('qr_code')) detector = new Ctor({ formats: ['qr_code'] });
        } catch {
          detector = null;
        }
      }
      const jsQR = detector ? null : (await import('jsqr')).default;

      const tick = async () => {
        if (!streamRef.current) return;
        try {
          if (!busyRef.current && video.readyState >= 2 && video.videoWidth > 0) {
            let text: string | null = null;
            if (detector) {
              const found = await detector.detect(video);
              text = found[0]?.rawValue ?? null;
            } else if (jsQR) {
              const scale = Math.min(1, DECODE_MAX_WIDTH / video.videoWidth);
              const w = Math.round(video.videoWidth * scale);
              const h = Math.round(video.videoHeight * scale);
              const canvas = (canvasRef.current ??= document.createElement('canvas'));
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, 0, 0, w, h);
                text = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })?.data ?? null;
              }
            }
            const now = Date.now();
            if (text && !(text === lastRef.current.text && now - lastRef.current.at < SAME_CODE_COOLDOWN_MS)) {
              lastRef.current = { text, at: now };
              await submit(text);
            } else if (text) {
              lastRef.current.at = now; // phiếu vẫn đang trước camera: kéo dài thời gian bỏ qua
            }
          }
        } catch {
          // khung hình lỗi: bỏ qua, thử khung sau
        }
        timerRef.current = window.setTimeout(tick, SCAN_INTERVAL_MS);
      };
      void tick();
    } catch (e) {
      stopCamera();
      const name = e instanceof DOMException ? e.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        setBlocked(true);
        return;
      }
      setCameraError(
        name === 'NotFoundError'
            ? 'Không tìm thấy camera trên thiết bị này.'
            : 'Không mở được camera (có thể ứng dụng khác đang dùng). Thử lại hoặc nhập mã tay.',
      );
    }
  }, [stopCamera, submit]);

  useEffect(() => stopCamera, [stopCamera]);

  // Biết trước quyền đang bị chặn (Chrome, Safari 16+…) → hiện hướng dẫn ngay; người dùng mở quyền
  // ở cài đặt rồi quay lại thì tự ẩn hướng dẫn.
  useEffect(() => {
    let status: PermissionStatus | null = null;
    const sync = () => {
      if (!status) return;
      if (status.state === 'denied') setBlocked(true);
      else setBlocked(false);
    };
    navigator.permissions
      ?.query({ name: 'camera' as PermissionName })
      .then((s) => {
        status = s;
        sync();
        s.addEventListener('change', sync);
      })
      .catch(() => {
        // Firefox… không hỗ trợ hỏi quyền camera: chỉ biết khi bấm Bật camera
      });
    return () => status?.removeEventListener('change', sync);
  }, []);

  const onManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manual.trim() || busy) return;
    await submit(manual);
    setManual('');
  };

  const afterEdit = (message: string) => {
    setFeedback({ tone: 'info', title: message });
    router.refresh();
  };

  return (
    <div className="space-y-5">
      <Card>
        <label htmlFor="paper-class" className="block text-sm font-semibold text-zinc-700">
          Thùng phiếu của lớp
        </label>
        <select
          id="paper-class"
          value={productId}
          onChange={(e) => setProductId(e.target.value)}
          className="mt-2 w-full rounded-xl border-2 border-zinc-300 bg-white px-3 py-3 text-lg font-semibold focus:border-burgundy focus:outline-none"
        >
          <option value="">— Chọn lớp —</option>
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label} ({t.paperCount} phiếu giấy)
            </option>
          ))}
        </select>
        {current && (
          <p className="mt-2 text-sm text-zinc-600">
            Đang ghi phiếu cho <b className="text-burgundy">{current.label}</b> · đã có {current.paperCount} phiếu giấy.
          </p>
        )}
      </Card>

      <Card>
        <div className="relative overflow-hidden rounded-xl bg-zinc-900">
          <video ref={videoRef} playsInline muted className={`aspect-[4/3] w-full object-cover ${cameraOn ? '' : 'hidden'}`} />
          {cameraOn ? (
            <div className="pointer-events-none absolute inset-0 grid place-items-center" aria-hidden>
              <div className={`size-[58%] max-w-72 rounded-2xl border-4 ${busy ? 'border-amber-300' : 'border-white/80'} shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]`} />
            </div>
          ) : (
            <div className="grid aspect-[4/3] w-full place-items-center p-6 text-center text-zinc-300">
              <div>
                <p className="text-5xl" aria-hidden>📷</p>
                <p className="mt-3 text-base">Bấm &quot;Bật camera&quot; rồi đưa mã QR trên phiếu vào khung.</p>
              </div>
            </div>
          )}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {cameraOn ? (
            <button type="button" onClick={stopCamera} className={`${btn.secondary} min-h-12 flex-1 text-base`}>
              Tắt camera
            </button>
          ) : (
            <button type="button" onClick={() => void startCamera()} className={`${btn.primary} min-h-12 flex-1 text-base`}>
              📷 Bật camera
            </button>
          )}
        </div>
        {blocked && !cameraOn && <CameraHelp onRetry={() => void startCamera()} />}
        {cameraError && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{cameraError}</p>}

        <form onSubmit={onManual} className="mt-4 flex gap-2">
          <input
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            placeholder="Hoặc nhập mã 5 ký tự trên phiếu"
            autoCapitalize="characters"
            autoComplete="off"
            maxLength={12}
            className="min-h-12 min-w-0 flex-1 rounded-xl border-2 border-zinc-300 px-3 text-lg tracking-widest uppercase focus:border-burgundy focus:outline-none"
          />
          <button type="submit" disabled={busy || !manual.trim()} className={`${btn.primary} min-h-12 px-5 text-base`}>
            Ghi
          </button>
        </form>
      </Card>

      {feedback && (
        <div
          role={feedback.tone === 'ok' || feedback.tone === 'info' ? 'status' : 'alert'}
          className={`rounded-2xl border-2 p-4 ${TONES[feedback.tone]}`}
        >
          <p className="text-lg font-bold">{feedback.title}</p>
          {feedback.detail && <p className="mt-1 text-base">{feedback.detail}</p>}
          {feedback.vote && (
            <VoteEditor
              key={`${feedback.vote.voteId}:${feedback.title}:${productId}`}
              vote={feedback.vote}
              targets={targets}
              preferTarget={productId}
              superAdmin={superAdmin}
              onDone={afterEdit}
              onError={(m) => setFeedback({ tone: 'error', title: 'Không sửa được', detail: m })}
            />
          )}
        </div>
      )}

      <Card title={`Phiếu bạn vừa quét (${recent.length})`}>
        {recent.length === 0 ? (
          <p className="text-sm text-zinc-500">Chưa có phiếu nào.</p>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {recent.map((v) => (
              <li key={v.voteId} className="py-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-mono text-xl font-bold">{v.serial}</span>
                  <span className="font-medium">{v.productLabel}</span>
                  <span className="text-xs text-zinc-500">{formatDateTime(v.at)}</span>
                  {v.replacedOnlineLabel && <Badge tone="amber">Thay online: {v.replacedOnlineLabel}</Badge>}
                  {!v.ownEditable && <Badge tone="zinc">Quá 30 phút</Badge>}
                </div>
                <VoteEditor
                  key={`${v.voteId}:${v.productId}:${productId}`}
                  vote={v}
                  targets={targets}
                  preferTarget={productId}
                  superAdmin={superAdmin}
                  compact
                  onDone={afterEdit}
                  onError={(m) => setFeedback({ tone: 'error', title: 'Không sửa được', detail: m })}
                />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

const TONES = {
  ok: 'border-emerald-400 bg-emerald-50 text-emerald-900',
  replace: 'border-orange-500 bg-orange-50 text-orange-950',
  info: 'border-sky-300 bg-sky-50 text-sky-900',
  warn: 'border-amber-400 bg-amber-50 text-amber-900',
  error: 'border-red-400 bg-red-50 text-red-900',
} as const;

function describe(r: PaperScanResult): Feedback {
  switch (r.kind) {
    case 'recorded':
      return { tone: 'ok', title: `✓ Phiếu ${r.serial} → ${r.productLabel}`, detail: 'Đã ghi 1 phiếu.', vote: r };
    case 'replaced':
      return r.sameClass
        ? {
            tone: 'ok',
            title: `✓ Phiếu ${r.serial} đã bầu online cho ${r.productLabel}, nay xác nhận bằng phiếu giấy`,
            detail: `Bầu online lúc ${formatDateTime(r.onlineAt)}. Số phiếu của lớp không đổi.`,
            vote: r,
          }
        : {
            tone: 'replace',
            title: `⟳ Đã thay phiếu online của ${r.replacedOnlineLabel} → tính cho ${r.productLabel}`,
            detail: `Phiếu ${r.serial} bầu online lúc ${formatDateTime(r.onlineAt)}. Phiếu giấy được ưu tiên: ${r.replacedOnlineLabel} −1, ${r.productLabel} +1. Xóa phiếu giấy này sẽ trả lại phiếu online.`,
            vote: r,
          };
    case 'same':
      return { tone: 'info', title: `Phiếu ${r.serial} đã ghi cho lớp này rồi`, detail: `Ghi lúc ${formatDateTime(r.at)}. Không ghi lại.` };
    case 'other':
      return {
        tone: 'warn',
        title: `⚠ Phiếu ${r.serial} đã ghi phiếu giấy cho ${r.productLabel}`,
        detail: `Lúc ${formatDateTime(r.at)}. Chưa thay đổi gì — chuyển sang lớp đang chọn nếu phiếu nằm nhầm thùng.`,
        vote: r,
      };
    case 'invalidated':
      return { tone: 'error', title: `✕ Phiếu ${r.serial} đã bị hủy`, detail: `Trước đó ghi cho ${r.productLabel}. Không tính phiếu này.` };
    case 'revoked':
      return { tone: 'error', title: `✕ Phiếu ${r.serial} đã bị vô hiệu`, detail: 'Không tính phiếu này.' };
    case 'not_found':
      return { tone: 'error', title: '✕ Không tìm thấy phiếu', detail: 'Mã không thuộc cuộc thi đang chạy (hoặc đọc sai). Thử quét lại hoặc nhập mã tay.' };
    case 'bad_qr':
      return { tone: 'error', title: '✕ Đây không phải mã QR phiếu bầu', detail: 'Đưa đúng mã QR in trên phiếu vào khung.' };
  }
}

/** Xóa (trả phiếu về chưa dùng) / chuyển lớp. Không tự sửa được → Super Admin nhập mật khẩu + lý do. */
function VoteEditor({
  vote,
  targets,
  preferTarget,
  superAdmin,
  compact,
  onDone,
  onError,
}: {
  vote: ScannedVote;
  targets: Target[];
  preferTarget: string;
  superAdmin: boolean;
  compact?: boolean;
  onDone: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [open, setOpen] = useState(!compact && vote.source !== 'ONLINE');
  const others = targets.filter((t) => t.id !== vote.productId);
  const [to, setTo] = useState(others.some((t) => t.id === preferTarget) ? preferTarget : (others[0]?.id ?? ''));
  const [password, setPassword] = useState('');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const needsElevation = !vote.ownEditable;

  if (needsElevation && !superAdmin) {
    return (
      <p className="mt-2 text-sm opacity-80">
        {vote.source === 'ONLINE' ? 'Phiếu bầu online' : 'Phiếu quét quá 30 phút hoặc do người khác quét'}: nhờ Super Admin sửa.
      </p>
    );
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-2 text-sm font-medium text-blue-700 underline underline-offset-2">
        Xóa / chuyển lớp…
      </button>
    );
  }

  const auth = needsElevation ? { password, reason } : {};
  const run = async (kind: 'delete' | 'move') => {
    if (needsElevation && (!password || reason.trim().length < 3)) {
      onError('Nhập mật khẩu Super Admin và lý do (ít nhất 3 ký tự).');
      return;
    }
    const target = targets.find((t) => t.id === to);
    const question =
      kind === 'delete'
        ? vote.replacedOnlineLabel
          ? `Xóa phiếu giấy ${vote.serial} (${vote.productLabel})? Phiếu online cũ của ${vote.replacedOnlineLabel} sẽ được trả lại.`
          : `Xóa lượt bầu của phiếu ${vote.serial} (${vote.productLabel})? Phiếu trở về chưa dùng.`
        : `Chuyển phiếu ${vote.serial} từ ${vote.productLabel} sang ${target?.label ?? '?'}?`;
    if (!window.confirm(question)) return;
    setPending(true);
    try {
      if (kind === 'delete') {
        const res = await deletePaperVote({ voteId: vote.voteId, ...auth });
        if (res.ok)
          onDone(
            res.data.restoredOnline
              ? `Đã xóa phiếu giấy ${res.data.serial} (${res.data.productLabel}). Đã trả lại phiếu online cho ${res.data.restoredOnline}.`
              : `Đã xóa lượt bầu phiếu ${res.data.serial} (${res.data.productLabel}). Phiếu trở về chưa dùng.`,
          );
        else onError(res.message);
      } else {
        const res = await movePaperVote({ voteId: vote.voteId, productId: to, ...auth });
        if (res.ok) onDone(`Đã chuyển phiếu ${res.data.serial}: ${res.data.from} → ${res.data.to}.`);
        else onError(res.message);
      }
    } catch {
      onError('Mất kết nối, vui lòng thử lại.');
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="mt-3 space-y-2 text-zinc-900">
      {needsElevation && (
        <div className="grid gap-2 rounded-xl border border-zinc-200 bg-white/70 p-3 sm:grid-cols-2">
          <p className="text-sm text-zinc-600 sm:col-span-2">
            {vote.source === 'ONLINE' ? 'Phiếu bầu online' : 'Phiếu quét quá 30 phút hoặc do người khác quét'} — cần mật khẩu Super Admin.
          </p>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Mật khẩu của bạn"
            autoComplete="current-password"
            className="min-h-11 rounded-lg border border-zinc-300 bg-white px-3"
          />
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Lý do (vd. phiếu bỏ nhầm thùng)"
            maxLength={300}
            className="min-h-11 rounded-lg border border-zinc-300 bg-white px-3"
          />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className="min-h-11 max-w-full min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-2"
          aria-label="Chuyển sang lớp"
        >
          {others.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
        <button type="button" disabled={pending || !to} onClick={() => void run('move')} className={`${btn.secondary} min-h-11`}>
          Chuyển lớp
        </button>
        <button type="button" disabled={pending} onClick={() => void run('delete')} className={`${btn.danger} min-h-11`}>
          Xóa
        </button>
      </div>
    </div>
  );
}
