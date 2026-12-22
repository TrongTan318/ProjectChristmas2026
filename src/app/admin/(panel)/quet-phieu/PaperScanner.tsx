'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, btn, Card } from '@/components/admin/ui';
import { centerCrop, clampZoom, decodeSize, DIGITAL_ZOOM, nextCameraId, pinchZoom, zoomRange, type ZoomRange } from '@/lib/camera-zoom';
import { formatDateTime } from '@/lib/format';
import type { RevokedTicket, RevokeScanResult } from '@/server/services/paper-revoke';
import type { PaperScanResult, ScannedVote } from '@/server/services/paper-votes';
import { deletePaperVote, movePaperVote, scanPaperVote, scanRevokeTicket, startRevokeMode, undoRevokeTicket } from './actions';
import { CameraHelp } from './CameraHelp';

interface Target {
  id: string;
  label: string;
  paperCount: number;
}

const STORAGE_KEY = 'paperScan.productId';
/** Lựa chọn "Phiếu hủy" trong ô chọn lớp (chỉ Super Admin) — không bao giờ lưu vào máy. */
const REVOKE_ID = '__revoke__';
/** Camera đã chọn trên máy này (sau / trước, hoặc webcam cụ thể trên laptop). */
const CAMERA_KEY = 'paperScan.camera';

type CameraChoice = { facing: 'environment' | 'user' } | { deviceId: string };

function loadCameraChoice(): CameraChoice | null {
  try {
    const v = JSON.parse(localStorage.getItem(CAMERA_KEY) ?? 'null') as unknown;
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (o.facing === 'user' || o.facing === 'environment') return { facing: o.facing };
      if (typeof o.deviceId === 'string' && o.deviceId) return { deviceId: o.deviceId };
    }
  } catch {
    // giá trị hỏng: dùng camera sau
  }
  return null;
}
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
  | { tone: 'ok' | 'replace' | 'revoke' | 'info' | 'warn' | 'error'; title: string; detail?: string; vote?: ScannedVote }
  | null;

export function PaperScanner({
  targets,
  recent,
  revoked,
  superAdmin,
}: {
  targets: Target[];
  recent: ScannedVote[];
  revoked: RevokedTicket[];
  superAdmin: boolean;
}) {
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

  // Đổi camera + zoom
  const [cameraIds, setCameraIds] = useState<string[]>([]);
  const [facing, setFacing] = useState<string | undefined>(undefined);
  const [zoom, setZoom] = useState(1);
  const [zoomInfo, setZoomInfo] = useState<{ range: ZoomRange; hardware: boolean }>({ range: { ...DIGITAL_ZOOM }, hardware: false });
  const zoomRef = useRef(1);
  const zoomInfoRef = useRef(zoomInfo);
  const hardwareZoomRef = useRef(false);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  /** Camera đang mở: hướng (điện thoại) hoặc deviceId (laptop). */
  const activeRef = useRef<{ facing?: string; deviceId?: string }>({});
  /** Mỗi lần bật camera một số mới: vòng đọc của lần bật cũ tự dừng khi đổi camera. */
  const sessionRef = useRef(0);
  const pinchRef = useRef<{ distance: number; zoom: number } | null>(null);

  // Chế độ "Phiếu hủy": vé hủy do server cấp sau khi Super Admin nhập mật khẩu (30 phút, chỉ giữ trong trang).
  const [revokeGrant, setRevokeGrant] = useState<{ grant: string; expiresAt: string; reason: string } | null>(null);
  const grantRef = useRef(revokeGrant);
  grantRef.current = revokeGrant;
  const [clock, setClock] = useState(() => Date.now());
  const revokeMode = productId === REVOKE_ID;
  const revokeLeftMs = revokeGrant ? new Date(revokeGrant.expiresAt).getTime() - clock : 0;
  useEffect(() => {
    if (!revokeGrant) return;
    const id = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [revokeGrant]);
  useEffect(() => {
    if (revokeGrant && revokeLeftMs <= 0) {
      setRevokeGrant(null);
      setFeedback({ tone: 'warn', title: 'Chế độ hủy phiếu đã hết 30 phút', detail: 'Nhập lại mật khẩu nếu cần hủy tiếp.' });
    }
  }, [revokeGrant, revokeLeftMs]);

  // Nhớ lớp đang chọn trên máy này (quét nhiều đợt không phải chọn lại). "Phiếu hủy" thì không nhớ.
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && targets.some((t) => t.id === saved)) setProductId(saved);
  }, [targets]);
  useEffect(() => {
    productRef.current = productId;
    if (productId && productId !== REVOKE_ID) localStorage.setItem(STORAGE_KEY, productId);
  }, [productId]);

  const current = targets.find((t) => t.id === productId);

  /** ok: 1 tiếng cao · replace (thay phiếu online): 2 tiếng lên giọng · revoke (đã hủy phiếu): 2 tiếng xuống giọng · bad: 1 tiếng trầm. */
  const beep = useCallback((sound: boolean | 'replace' | 'revoke') => {
    const kind = sound === 'replace' || sound === 'revoke' ? sound : sound ? 'ok' : 'bad';
    try {
      const ctx = audioRef.current;
      if (ctx) {
        const notes = kind === 'replace' ? [660, 990] : kind === 'revoke' ? [880, 440] : kind === 'ok' ? [1046] : [220];
        const len = kind === 'bad' ? 0.35 : 0.15;
        notes.forEach((freq, i) => {
          const at = ctx.currentTime + i * 0.18;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.frequency.value = freq;
          osc.type = kind === 'bad' ? 'square' : kind === 'replace' ? 'triangle' : kind === 'revoke' ? 'sawtooth' : 'sine';
          gain.gain.setValueAtTime(0.18, at);
          gain.gain.exponentialRampToValueAtTime(0.001, at + len);
          osc.connect(gain).connect(ctx.destination);
          osc.start(at);
          osc.stop(at + len);
        });
      }
      navigator.vibrate?.(kind === 'ok' ? 60 : kind === 'replace' ? [60, 60, 60, 60, 160] : kind === 'revoke' ? [200, 80, 200] : [80, 60, 80]);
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
      if (pid === REVOKE_ID) {
        const grant = grantRef.current;
        if (!grant) {
          setFeedback({ tone: 'warn', title: 'Chưa bật chế độ hủy phiếu', detail: 'Nhập mật khẩu Super Admin rồi bấm "Bật chế độ hủy".' });
          beep(false);
          return;
        }
        busyRef.current = true;
        setBusy(true);
        try {
          const res = await scanRevokeTicket({ grant: grant.grant, text });
          if (!res.ok) {
            if (res.message.includes('hết hạn')) setRevokeGrant(null);
            setFeedback({ tone: 'error', title: 'Không hủy được', detail: res.message });
            beep(false);
            return;
          }
          const fb = describeRevoke(res.data);
          setFeedback(fb);
          beep(res.data.kind === 'revoked' ? 'revoke' : false);
          if (res.data.kind === 'revoked') router.refresh();
        } catch {
          setFeedback({ tone: 'error', title: 'Mất kết nối', detail: 'Kiểm tra mạng rồi quét lại phiếu này.' });
          beep(false);
        } finally {
          busyRef.current = false;
          setBusy(false);
        }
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
    sessionRef.current++;
    window.clearTimeout(timerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    trackRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
  }, []);

  const applyZoom = useCallback((value: number) => {
    const z = clampZoom(value, zoomInfoRef.current.range);
    zoomRef.current = z;
    setZoom(z);
    const track = trackRef.current;
    if (hardwareZoomRef.current && track) {
      // Zoom thật của camera (Chrome Android); lỗi thì giữ nguyên.
      track.applyConstraints({ advanced: [{ zoom: z } as MediaTrackConstraintSet] }).catch(() => undefined);
    }
  }, []);

  const startCamera = useCallback(async (choice?: CameraChoice) => {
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
    const pick: CameraChoice = choice ?? loadCameraChoice() ?? { facing: 'environment' };
    // Độ phân giải cao hơn để zoom số vẫn đủ nét; khi không zoom ảnh vẫn được thu nhỏ trước khi đọc.
    const size = { width: { ideal: 1920 }, height: { ideal: 1080 } };
    const open = (c: CameraChoice) =>
      navigator.mediaDevices.getUserMedia({
        video: 'deviceId' in c ? { deviceId: { exact: c.deviceId }, ...size } : { facingMode: { ideal: c.facing }, ...size },
        audio: false,
      });
    const session = ++sessionRef.current;
    try {
      let stream: MediaStream;
      try {
        stream = await open(pick);
      } catch (e) {
        // Webcam đã chọn không còn (rút ra, máy khác) → về camera sau.
        if ('deviceId' in pick && e instanceof DOMException && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError')) {
          localStorage.removeItem(CAMERA_KEY);
          stream = await open({ facing: 'environment' });
        } else throw e;
      }
      if (session !== sessionRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();
      setCameraOn(true);

      const track = stream.getVideoTracks()[0] ?? null;
      trackRef.current = track;
      const settings = track?.getSettings() ?? {};
      activeRef.current = { facing: settings.facingMode, deviceId: settings.deviceId };
      setFacing(settings.facingMode);
      const caps = (track?.getCapabilities?.() ?? {}) as { zoom?: { min?: number; max?: number; step?: number } };
      const info = zoomRange(caps.zoom);
      hardwareZoomRef.current = info.hardware;
      zoomInfoRef.current = info;
      setZoomInfo(info);
      zoomRef.current = info.range.min;
      setZoom(info.range.min);
      navigator.mediaDevices
        .enumerateDevices()
        .then((list) => setCameraIds(list.filter((d) => d.kind === 'videoinput' && d.deviceId).map((d) => d.deviceId)))
        .catch(() => setCameraIds([]));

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
        if (!streamRef.current || session !== sessionRef.current) return;
        try {
          if (!busyRef.current && video.readyState >= 2 && video.videoWidth > 0) {
            let text: string | null = null;
            // Zoom số: chỉ đọc vùng giữa khung, ở độ phân giải gốc (mã nhỏ / ở xa đọc tốt hơn).
            const digital = !hardwareZoomRef.current && zoomRef.current > 1;
            if (detector && !digital) {
              const found = await detector.detect(video);
              text = found[0]?.rawValue ?? null;
            } else {
              const crop = centerCrop(video.videoWidth, video.videoHeight, digital ? zoomRef.current : 1);
              const { w, h } = decodeSize(crop.sw, crop.sh, DECODE_MAX_WIDTH);
              const canvas = (canvasRef.current ??= document.createElement('canvas'));
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, w, h);
                if (detector) text = (await detector.detect(canvas))[0]?.rawValue ?? null;
                else if (jsQR) text = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })?.data ?? null;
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
        if (session === sessionRef.current) timerRef.current = window.setTimeout(tick, SCAN_INTERVAL_MS);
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

  /** Điện thoại: đổi camera sau ↔ trước. Laptop / máy không báo hướng camera: lần lượt từng webcam. */
  const switchCamera = useCallback(async () => {
    const { facing, deviceId } = activeRef.current;
    let next: CameraChoice | null = null;
    if (facing === 'user' || facing === 'environment') next = { facing: facing === 'user' ? 'environment' : 'user' };
    else {
      const id = nextCameraId(cameraIds, deviceId ?? null);
      if (id) next = { deviceId: id };
    }
    if (!next) return;
    localStorage.setItem(CAMERA_KEY, JSON.stringify(next));
    stopCamera();
    await startCamera(next);
  }, [cameraIds, startCamera, stopCamera]);

  const touchDistance = (t: React.TouchList) => Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY);
  const onTouchStart = (e: React.TouchEvent) => {
    if (cameraOn && e.touches.length === 2) pinchRef.current = { distance: touchDistance(e.touches), zoom: zoomRef.current };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const start = pinchRef.current;
    if (!start || e.touches.length !== 2) return;
    applyZoom(pinchZoom(start.zoom, start.distance, touchDistance(e.touches), zoomInfoRef.current.range));
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length < 2) pinchRef.current = null;
  };

  const digitalZoom = !zoomInfo.hardware && zoom > 1;
  // Không lật hình như soi gương (kể cả camera trước / webcam laptop): chữ và mã trên phiếu luôn đúng chiều.
  const videoTransform = digitalZoom ? `scale(${zoom})` : '';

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
          onChange={(e) => {
            setProductId(e.target.value);
            if (e.target.value !== REVOKE_ID) setRevokeGrant(null);
          }}
          className={`mt-2 w-full rounded-xl border-2 bg-white px-3 py-3 text-lg font-semibold focus:outline-none ${revokeMode ? 'border-red-500 text-red-700 focus:border-red-600' : 'border-zinc-300 focus:border-burgundy'}`}
        >
          <option value="">— Chọn lớp —</option>
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label} ({t.paperCount} phiếu giấy)
            </option>
          ))}
          {superAdmin && <option value={REVOKE_ID}>🚫 Phiếu hủy (vô hiệu phiếu)</option>}
        </select>
        {current && (
          <p className="mt-2 text-sm text-zinc-600">
            Đang ghi phiếu cho <b className="text-burgundy">{current.label}</b> · đã có {current.paperCount} phiếu giấy.
          </p>
        )}
        {revokeMode && !revokeGrant && (
          <RevokeModeForm
            onStarted={(g) => {
              setRevokeGrant(g);
              setClock(Date.now());
              setFeedback(null);
            }}
          />
        )}
        {revokeMode && revokeGrant && (
          <div role="status" className="mt-3 rounded-xl border-2 border-red-700 bg-red-600 p-3 text-white">
            <p className="text-lg font-bold">🚫 ĐANG Ở CHẾ ĐỘ HỦY PHIẾU · còn {formatLeft(revokeLeftMs)}</p>
            <p className="mt-1 text-sm">
              Mỗi phiếu quét / nhập mã sẽ bị vô hiệu. Phiếu đã bầu thì lượt bầu bị hủy theo. Lý do: <b>{revokeGrant.reason}</b>
            </p>
            <button
              type="button"
              onClick={() => {
                setRevokeGrant(null);
                setProductId('');
              }}
              className="mt-2 min-h-11 rounded-lg bg-white px-4 text-sm font-semibold text-red-700"
            >
              Thoát chế độ hủy
            </button>
          </div>
        )}
      </Card>

      <Card>
        <div
          className="relative overflow-hidden rounded-xl bg-zinc-900"
          style={cameraOn ? { touchAction: 'pan-y' } : undefined}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onTouchCancel={onTouchEnd}
        >
          <video
            ref={videoRef}
            playsInline
            muted
            style={videoTransform ? { transform: videoTransform } : undefined}
            className={`aspect-[4/3] w-full object-cover transition-transform duration-100 ${cameraOn ? '' : 'hidden'}`}
          />
          {cameraOn ? (
            <div className="pointer-events-none absolute inset-0 grid place-items-center" aria-hidden>
              <div className={`aspect-square w-[58%] max-w-72 rounded-2xl border-4 ${busy ? 'border-amber-300' : revokeMode && revokeGrant ? 'border-red-500' : 'border-white/80'} shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]`} />
              {zoom > 1 && (
                <span className="absolute top-2 right-2 rounded-full bg-black/60 px-2.5 py-1 text-sm font-semibold text-white">{zoom.toFixed(1)}×</span>
              )}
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
            <>
              <button type="button" onClick={stopCamera} className={`${btn.secondary} min-h-12 flex-1 text-base`}>
                Tắt camera
              </button>
              {cameraIds.length > 1 && (
                <button type="button" onClick={() => void switchCamera()} className={`${btn.secondary} min-h-12 flex-1 text-base`}>
                  🔄 Đổi camera{facing === 'user' ? ' (đang: trước)' : facing === 'environment' ? ' (đang: sau)' : ''}
                </button>
              )}
            </>
          ) : (
            <button type="button" onClick={() => void startCamera()} className={`${btn.primary} min-h-12 flex-1 text-base`}>
              📷 Bật camera
            </button>
          )}
        </div>
        {cameraOn && (
          <div className="mt-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Thu nhỏ"
                onClick={() => applyZoom(zoom - zoomInfo.range.step)}
                disabled={zoom <= zoomInfo.range.min}
                className={`${btn.secondary} min-h-12 min-w-12 text-2xl leading-none`}
              >
                −
              </button>
              <input
                type="range"
                aria-label="Zoom camera"
                min={zoomInfo.range.min}
                max={zoomInfo.range.max}
                step={0.1}
                value={zoom}
                onChange={(e) => applyZoom(Number(e.target.value))}
                className="h-12 min-w-0 flex-1 accent-burgundy"
              />
              <button
                type="button"
                aria-label="Phóng to"
                onClick={() => applyZoom(zoom + zoomInfo.range.step)}
                disabled={zoom >= zoomInfo.range.max}
                className={`${btn.secondary} min-h-12 min-w-12 text-2xl leading-none`}
              >
                +
              </button>
              <span className="w-14 text-right font-mono text-base font-semibold tabular-nums">{zoom.toFixed(1)}×</span>
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              Zoom {zoomInfo.hardware ? 'bằng camera' : 'số (đọc vùng giữa khung)'} · trên điện thoại có thể chụm 2 ngón trên hình.
            </p>
          </div>
        )}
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

      {superAdmin && (revokeMode || revoked.length > 0) && (
        <Card title={`Phiếu bạn vừa hủy (${revoked.length})`}>
          {revoked.length === 0 ? (
            <p className="text-sm text-zinc-500">Chưa hủy phiếu nào.</p>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {revoked.map((t) => (
                <RevokedRow
                  key={t.tokenId}
                  ticket={t}
                  onDone={afterEdit}
                  onError={(m) => setFeedback({ tone: 'error', title: 'Không gỡ được', detail: m })}
                />
              ))}
            </ul>
          )}
        </Card>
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
  revoke: 'border-red-800 bg-red-600 text-white',
  replace: 'border-orange-500 bg-orange-50 text-orange-950',
  info: 'border-sky-300 bg-sky-50 text-sky-900',
  warn: 'border-amber-400 bg-amber-50 text-amber-900',
  error: 'border-red-400 bg-red-50 text-red-900',
} as const;

function formatLeft(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function describeRevoke(r: RevokeScanResult): Feedback {
  switch (r.kind) {
    case 'revoked':
      return {
        tone: 'revoke',
        title: `🚫 Đã hủy phiếu ${r.serial}${r.voidedLabel ? ` · lượt bầu của ${r.voidedLabel} bị hủy (−1)` : ''}`,
        detail: `Lý do: ${r.reason}. Quét nhầm? Bấm "Gỡ hủy" ở danh sách "Phiếu bạn vừa hủy" trong 30 phút.`,
      };
    case 'already_revoked':
      return { tone: 'info', title: `Phiếu ${r.serial} đã bị vô hiệu từ trước`, detail: r.reason ? `Lý do: ${r.reason}. Không làm gì thêm.` : 'Không làm gì thêm.' };
    default:
      return describe(r);
  }
}

/** Bật chế độ hủy: mật khẩu Super Admin + lý do → vé hủy 30 phút. */
function RevokeModeForm({ onStarted }: { onStarted: (g: { grant: string; expiresAt: string; reason: string }) => void }) {
  const [password, setPassword] = useState('');
  const [reason, setReason] = useState('Phiếu hủy');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.confirm(`Bật chế độ HỦY PHIẾU trong 30 phút?\nMỗi phiếu quét sẽ bị vô hiệu; phiếu đã bầu thì lượt bầu bị hủy theo.\nLý do: ${reason}`)) return;
    setPending(true);
    setError('');
    try {
      const res = await startRevokeMode({ password, reason });
      if (res.ok) onStarted({ ...res.data, reason: reason.trim() });
      else setError(res.message);
    } catch {
      setError('Mất kết nối, thử lại.');
    } finally {
      setPending(false);
      setPassword('');
    }
  };
  return (
    <form onSubmit={start} className="mt-3 space-y-3 rounded-xl border-2 border-red-300 bg-red-50 p-3">
      <p className="text-sm font-semibold text-red-800">
        Chế độ hủy: mỗi phiếu quét sẽ bị <b>vô hiệu</b> (phiếu đã bầu thì lượt bầu bị hủy, lớp bị trừ 1). Người hủy tự gỡ được trong 30 phút.
      </p>
      <label className="block text-sm font-medium text-zinc-700">
        Lý do (ghi cho mọi phiếu quét hủy)
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          required
          minLength={3}
          maxLength={300}
          className="mt-1 min-h-12 w-full rounded-xl border-2 border-zinc-300 px-3 text-base focus:border-red-500 focus:outline-none"
        />
      </label>
      <label className="block text-sm font-medium text-zinc-700">
        Mật khẩu Super Admin
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="current-password"
          className="mt-1 min-h-12 w-full rounded-xl border-2 border-zinc-300 px-3 text-base focus:border-red-500 focus:outline-none"
        />
      </label>
      {error && <p className="rounded-lg bg-red-100 px-3 py-2 text-sm text-red-800">{error}</p>}
      <button type="submit" disabled={pending || !password} className="min-h-12 w-full rounded-xl bg-red-600 px-4 text-base font-bold text-white disabled:opacity-60">
        {pending ? 'Đang kiểm tra…' : '🚫 Bật chế độ hủy (30 phút)'}
      </button>
    </form>
  );
}

function RevokedRow({ ticket, onDone, onError }: { ticket: RevokedTicket; onDone: (m: string) => void; onError: (m: string) => void }) {
  const [pending, setPending] = useState(false);
  const undo = async () => {
    const q = ticket.voidedLabel
      ? `Gỡ hủy phiếu ${ticket.serial}? Phiếu và lượt bầu của ${ticket.voidedLabel} được khôi phục.`
      : `Gỡ hủy phiếu ${ticket.serial}? Phiếu trở lại như trước khi hủy.`;
    if (!window.confirm(q)) return;
    setPending(true);
    try {
      const res = await undoRevokeTicket({ tokenId: ticket.tokenId });
      if (res.ok) onDone(`Đã gỡ hủy phiếu ${res.data.serial}${res.data.restoredLabel ? ` · khôi phục lượt bầu cho ${res.data.restoredLabel}` : ''}.`);
      else onError(res.message);
    } catch {
      onError('Mất kết nối, thử lại.');
    } finally {
      setPending(false);
    }
  };
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
      <span className="font-mono text-xl font-bold text-red-700">{ticket.serial}</span>
      <span className="text-xs text-zinc-500">{formatDateTime(ticket.at)}</span>
      {ticket.voidedLabel && <Badge tone="red">Hủy lượt bầu: {ticket.voidedLabel}</Badge>}
      <span className="text-sm text-zinc-600">{ticket.reason}</span>
      {ticket.undoable ? (
        <button type="button" onClick={() => void undo()} disabled={pending} className={`${btn.secondary} ml-auto min-h-11 text-sm`}>
          {pending ? 'Đang gỡ…' : '↩ Gỡ hủy'}
        </button>
      ) : (
        <Badge tone="zinc">Quá 30 phút</Badge>
      )}
    </li>
  );
}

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
