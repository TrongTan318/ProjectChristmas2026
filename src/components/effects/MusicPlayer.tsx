'use client';

import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { MEDIA_EVENT, type MediaEventDetail } from './media-events';

interface Track {
  src: string;
  title: string;
}

const KEY = 'music-enabled';
const VOLUME_KEY = 'music-volume';
// Nhạc nền chỉ để làm không khí: mặc định nhỏ; người xem tự kéo to hơn, trình duyệt nhớ mức đã chọn.
const DEFAULT_VOLUME = 0.3;
// Sự kiện được trình duyệt tính là "người dùng tương tác" → cho phép phát âm thanh.
const UNLOCK_EVENTS = ['pointerdown', 'touchend', 'keydown'] as const;

function readPreference(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'false';
  } catch {
    return true;
  }
}

function writePreference(on: boolean) {
  try {
    localStorage.setItem(KEY, String(on));
  } catch {
    // trình duyệt chặn lưu trữ: chỉ áp dụng cho phiên hiện tại
  }
}

function readVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_KEY);
    const v = raw === null ? NaN : Number(raw);
    return Number.isFinite(v) && v >= 0 && v <= 1 ? v : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}

function writeVolume(v: number) {
  try {
    localStorage.setItem(VOLUME_KEY, String(v));
  } catch {
    // trình duyệt chặn lưu trữ: chỉ áp dụng cho phiên hiện tại
  }
}

/** iOS Safari không cho trang đổi âm lượng (audio.volume luôn là 1) → ẩn thanh kéo ở đó. */
function canSetVolume(): boolean {
  const probe = new Audio();
  probe.volume = 0.5;
  return probe.volume === 0.5;
}

/** Trang không phát nhạc nền: quản trị, và quay số (có nhạc hồi hộp / chúc mừng riêng). */
function isSilentPath(path: string): boolean {
  return path.startsWith('/admin') || path.startsWith('/quay-so');
}

function shuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Nhạc nền phát ngẫu nhiên, nối bài liên tục. Nằm ở root layout nên không bị
 * ngắt khi chuyển trang. Trình duyệt chặn tự phát → nếu bị chặn thì phát ở lần
 * chạm/bấm/gõ phím đầu tiên. Ẩn và dừng ở trang quản trị và trang quay số.
 *
 * iOS chỉ cho phát khi play() được gọi ngay trong sự kiện của người dùng, nên
 * mọi chỗ đổi bài đều gán src + play() trực tiếp, không qua state/effect.
 */
export function MusicPlayer({ tracks }: { tracks: Track[] }) {
  const pathname = usePathname();
  // Ẩn và dừng ở trang quản trị và trang quay số (trang quay số có nhạc hồi hộp / chúc mừng riêng).
  const hidden = isSilentPath(pathname);
  const audioRef = useRef<HTMLAudioElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const queueRef = useRef<Track[]>([]);
  const errorsRef = useRef(0);
  // Video đang phát trên trang (YouTube / MP4): còn ít nhất một thì nhạc nền nhường tiếng.
  const mediaRef = useRef(new Set<string>());
  const resumeAfterMediaRef = useRef(false);
  const [title, setTitle] = useState('');
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(DEFAULT_VOLUME);
  const [volumeSupported, setVolumeSupported] = useState(false);
  const [volumeOpen, setVolumeOpen] = useState(false);
  // Điện thoại: thu gọn thành 1 nút tròn để không che nội dung; chạm vào mới bung đủ nút. Từ sm luôn bung.
  const [expanded, setExpanded] = useState(false);

  /** Nạp bài ngẫu nhiên kế tiếp; hết vòng thì xáo lại (tránh lặp ngay bài vừa phát). */
  const loadNext = useCallback(
    (autoplay: boolean) => {
      const audio = audioRef.current;
      if (!audio) return;
      if (queueRef.current.length === 0) {
        let q = shuffle(tracks);
        if (q.length > 1 && q[0].src === audio.dataset.src) q = [...q.slice(1), q[0]];
        queueRef.current = q;
      }
      const t = queueRef.current.shift()!;
      audio.dataset.src = t.src;
      audio.src = t.src;
      setTitle(t.title);
      if (autoplay) void audio.play().catch(() => {});
    },
    [tracks],
  );

  // Khởi động: thử phát ngay; bị chặn thì chờ tương tác đầu tiên.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || tracks.length === 0) return;
    const v = readVolume();
    audio.volume = v;
    setVolume(v);
    setVolumeSupported(canSetVolume());
    loadNext(false);
    if (!readPreference()) return;

    const cleanup = () => {
      for (const e of UNLOCK_EVENTS) window.removeEventListener(e, unlock, true);
    };
    const unlock = (e?: Event) => {
      // Chạm vào nút nhạc: để nút tự xử lý.
      if (e?.target instanceof Node && controlsRef.current?.contains(e.target)) return;
      if (!readPreference() || isSilentPath(location.pathname)) return cleanup();
      // Đang xem video: không bật nhạc chen vào (hết video, nhạc tự phát lại).
      if (mediaRef.current.size > 0) return;
      audio.play().then(cleanup, () => {});
    };
    for (const e of UNLOCK_EVENTS) window.addEventListener(e, unlock, true);
    unlock();
    return cleanup;
  }, [tracks, loadNext]);

  // Vào trang quản trị (điều hướng phía client) thì dừng.
  useEffect(() => {
    if (hidden) audioRef.current?.pause();
  }, [hidden]);

  // Rời tab / chuyển app / khóa màn hình: tạm dừng (điện thoại không phát ngầm nữa);
  // quay lại thì phát tiếp, chỉ khi lúc rời đi nhạc đang phát.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    let resumeOnReturn = false;
    const resumeOnTouch = () => void audio.play().catch(() => {});
    const onVisibility = () => {
      if (document.hidden) {
        resumeOnReturn = !audio.paused;
        if (resumeOnReturn) audio.pause();
        return;
      }
      if (!resumeOnReturn || !readPreference() || isSilentPath(location.pathname)) return;
      resumeOnReturn = false;
      if (mediaRef.current.size > 0) {
        resumeAfterMediaRef.current = true; // video vẫn đang mở: chờ hết video rồi mới phát
        return;
      }
      // Trình duyệt chặn phát lại khi chưa chạm: phát ở lần chạm kế tiếp.
      audio.play().catch(() => window.addEventListener('pointerdown', resumeOnTouch, { once: true, capture: true }));
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointerdown', resumeOnTouch, true);
    };
  }, [tracks]);

  // Video bắt đầu phát → tạm dừng nhạc (không đổi lựa chọn bật/tắt của khách);
  // video cuối cùng dừng / hết → phát lại, chỉ khi lúc video bắt đầu nhạc đang phát.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onMedia = (e: Event) => {
      const { id, playing: mediaPlaying } = (e as CustomEvent<MediaEventDetail>).detail;
      const active = mediaRef.current;
      const wasActive = active.size > 0;
      if (mediaPlaying) active.add(id);
      else active.delete(id);
      if (!wasActive && active.size > 0) {
        resumeAfterMediaRef.current = !audio.paused;
        audio.pause();
      } else if (wasActive && active.size === 0) {
        const resume = resumeAfterMediaRef.current;
        resumeAfterMediaRef.current = false;
        if (resume && readPreference() && !isSilentPath(location.pathname)) void audio.play().catch(() => {});
      }
    };
    window.addEventListener(MEDIA_EVENT, onMedia);
    return () => window.removeEventListener(MEDIA_EVENT, onMedia);
  }, [tracks]);

  // Ô âm lượng / cụm nút đang mở (điện thoại): chạm ra ngoài hoặc bấm Esc thì đóng.
  useEffect(() => {
    if (!volumeOpen && !expanded) return;
    const close = () => {
      setVolumeOpen(false);
      setExpanded(false);
    };
    const onPointer = (e: PointerEvent) => {
      if (e.target instanceof Node && !controlsRef.current?.contains(e.target)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [volumeOpen, expanded]);

  if (tracks.length === 0) return null;

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      writePreference(false);
      audio.pause();
    } else {
      writePreference(true);
      void audio.play().catch(() => {});
    }
  };

  const changeVolume = (v: number) => {
    setVolume(v);
    writeVolume(v);
    if (audioRef.current) audioRef.current.volume = v;
  };

  return (
    <>
      <audio
        ref={audioRef}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPlaying={() => (errorsRef.current = 0)}
        onPause={() => setPlaying(false)}
        onEnded={() => loadNext(true)}
        onError={() => {
          // File hỏng/thiếu: bỏ qua sang bài khác; cả danh sách đều lỗi thì dừng.
          errorsRef.current += 1;
          if (errorsRef.current < tracks.length && readPreference()) loadNext(true);
        }}
      />
      {!hidden && (
        <div ref={controlsRef} className="fixed bottom-4 left-4 z-50 flex flex-col items-start gap-2">
          {volumeOpen && (
            <div id="music-volume" className="glass glass-clear w-64 max-w-[calc(100vw-2rem)] rounded-2xl !bg-ink/75 px-4 pt-3 pb-1 text-ivory">
              <label htmlFor="music-volume-range" className="flex items-center justify-between text-sm font-semibold">
                <span>Âm lượng nhạc nền</span>
                <span className="text-gold-light tabular-nums">{Math.round(volume * 100)}%</span>
              </label>
              {/* Cao 40px để kéo bằng ngón tay dễ trên điện thoại */}
              <input
                id="music-volume-range"
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(volume * 100)}
                onChange={(e) => changeVolume(Number(e.target.value) / 100)}
                className="h-10 w-full cursor-pointer accent-[#d4af37]"
              />
            </div>
          )}
          {!expanded && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              aria-expanded={false}
              aria-controls="music-controls"
              aria-label={playing ? 'Nhạc nền đang phát — mở điều khiển' : 'Nhạc nền đang tắt — mở điều khiển'}
              className="glass glass-clear grid size-14 place-items-center rounded-full !bg-ink/55 text-gold sm:hidden"
            >
              {playing ? (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3a4.5 4.5 0 00-2.5-4v8a4.5 4.5 0 002.5-4zM14 3.2v2.1a7 7 0 010 13.4v2.1a9 9 0 000-17.6z" />
                </svg>
              ) : (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M16.5 12A4.5 4.5 0 0014 8v2.2l2.5 2.5V12zM19 12a7 7 0 01-.6 2.8l1.5 1.5A9 9 0 0014 3.2v2.1a7 7 0 015 6.7zM4.3 3L3 4.3 7.7 9H3v6h4l5 5v-6.7l4.3 4.3a7 7 0 01-2.3 1.2v2.1a9 9 0 003.7-1.8l2 2 1.3-1.3L4.3 3zM12 4L9.9 6.1 12 8.2V4z" />
                </svg>
              )}
            </button>
          )}
          <div
            id="music-controls"
            // Kính trong, thêm lớp tối để vẫn rõ trên trang nền sáng (trang bình chọn)
            className={`glass glass-clear items-center gap-1 rounded-full !bg-ink/55 p-1 sm:flex ${expanded ? 'flex' : 'hidden'}`}
          >
            <button
              type="button"
              onClick={toggle}
              aria-pressed={playing}
              aria-label={playing ? 'Tắt nhạc' : 'Bật nhạc'}
              title={title}
              className="grid size-12 place-items-center rounded-full text-gold hover:bg-ivory/10"
            >
              {playing ? (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3a4.5 4.5 0 00-2.5-4v8a4.5 4.5 0 002.5-4zM14 3.2v2.1a7 7 0 010 13.4v2.1a9 9 0 000-17.6z" />
                </svg>
              ) : (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M16.5 12A4.5 4.5 0 0014 8v2.2l2.5 2.5V12zM19 12a7 7 0 01-.6 2.8l1.5 1.5A9 9 0 0014 3.2v2.1a7 7 0 015 6.7zM4.3 3L3 4.3 7.7 9H3v6h4l5 5v-6.7l4.3 4.3a7 7 0 01-2.3 1.2v2.1a9 9 0 003.7-1.8l2 2 1.3-1.3L4.3 3zM12 4L9.9 6.1 12 8.2V4z" />
                </svg>
              )}
            </button>
            {tracks.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  writePreference(true);
                  loadNext(true);
                }}
                aria-label="Chuyển bài tiếp"
                className="grid size-12 place-items-center rounded-full text-gold hover:bg-ivory/10"
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M6 18l8.5-6L6 6v12zm10-12v12h2V6h-2z" />
                </svg>
              </button>
            )}
            {volumeSupported && (
              <button
                type="button"
                onClick={() => setVolumeOpen((o) => !o)}
                aria-expanded={volumeOpen}
                aria-controls="music-volume"
                aria-label="Chỉnh âm lượng"
                className={`grid size-12 place-items-center rounded-full text-gold hover:bg-ivory/10 ${volumeOpen ? 'bg-ivory/15' : ''}`}
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M5 3h2v6h2v2H3V9h2zm0 10h2v8H5zm6-10h2v12h2v2H9v-2h2zm0 16h2v2h-2zm6-16h2v4h2v2h-6V7h2zm0 8h2v10h-2z" />
                </svg>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setVolumeOpen(false);
                setExpanded(false);
              }}
              aria-label="Thu gọn điều khiển nhạc"
              className="grid size-12 place-items-center rounded-full text-ivory/70 hover:bg-ivory/10 sm:hidden"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        </div>
      )}
    </>
  );
}
