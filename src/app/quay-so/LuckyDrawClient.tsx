'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Snowfall } from '@/components/effects/Snowfall';
import { Fireworks } from '@/components/lucky-draw/Fireworks';
import { DrawSound } from '@/components/lucky-draw/sound';
import {
  flipIntervalAt,
  flipIntervalMs,
  formatLuckySerial,
  reelCount,
  reelStopTimes,
  serialDigits,
  slowdownMs,
} from '@/domain/lucky-draw';
import type { LuckyDrawEntry, LuckyDrawState, PublicLuckySettings } from '@/server/services/lucky-draw';

type Phase = 'idle' | 'spinning' | 'revealed';

const POLL_MS = 3000;
/** Phím bấm quay: Space/Enter, và PageDown/→ của bút trình chiếu. */
const SPIN_KEYS = new Set([' ', 'Enter', 'PageDown', 'ArrowRight']);

interface ReelView {
  digits: number[];
  flips: number[];
  flipMs: number[];
  locked: boolean[];
}

function idleView(reels: number, serial?: number): ReelView {
  return {
    digits: serial !== undefined ? serialDigits(serial, reels) : Array<number>(reels).fill(0),
    flips: Array<number>(reels).fill(0),
    flipMs: Array<number>(reels).fill(80),
    locked: Array<boolean>(reels).fill(false),
  };
}

/**
 * Màn hình quay số. Số trúng do server bốc (POST /api/admin/lucky-draw/draw, chỉ quản trị viên);
 * trình duyệt chỉ diễn hiệu ứng tới đúng số đó. Máy không đăng nhập vẫn xem được: khi phát hiện số
 * mới (polling) thì diễn lại hiệu ứng quay tới số đó.
 */
export function LuckyDrawClient({
  initial,
  canDraw,
  contestName,
}: {
  initial: LuckyDrawState;
  canDraw: boolean;
  contestName: string;
}) {
  const [state, setState] = useState(initial);
  const reels = reelCount(state.maxSerial);
  const [view, setView] = useState<ReelView>(() => idleView(reels, initial.draws[0]?.serial));
  const [phase, setPhase] = useState<Phase>('idle');
  const [winner, setWinner] = useState<LuckyDrawEntry | null>(null);
  const [revealed, setRevealed] = useState(() => new Set(initial.draws.map((d) => d.id)));
  const [fireTrigger, setFireTrigger] = useState(0);
  const [flashKey, setFlashKey] = useState(0);
  const [error, setError] = useState('');
  const [muted, setMuted] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  const soundRef = useRef<DrawSound | null>(null);
  const phaseRef = useRef<Phase>('idle');
  const rafRef = useRef(0);
  const seenRef = useRef(new Set(initial.draws.map((d) => d.id)));
  const settingsRef = useRef<PublicLuckySettings>(initial.settings);
  useEffect(() => {
    settingsRef.current = state.settings;
  }, [state.settings]);

  const setPhaseBoth = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  }, []);

  // Âm thanh: tạo một lần, cập nhật khi admin đổi nhạc / âm lượng.
  useEffect(() => {
    soundRef.current ??= new DrawSound();
    return () => soundRef.current?.stopAll();
  }, []);
  useEffect(() => {
    soundRef.current?.configure({
      volume: state.settings.volume,
      suspenseUrl: state.settings.suspenseUrl,
      celebrateUrl: state.settings.celebrateUrl,
    });
  }, [state.settings.volume, state.settings.suspenseUrl, state.settings.celebrateUrl]);
  useEffect(() => soundRef.current?.setMuted(muted), [muted]);

  // Số ô thay đổi (seri vượt 9999) khi đang chờ → dựng lại ô.
  useEffect(() => {
    if (phaseRef.current !== 'spinning') setView((v) => (v.digits.length === reels ? v : idleView(reels)));
  }, [reels]);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const reveal = useCallback((entry: LuckyDrawEntry) => {
    setPhaseBoth('revealed');
    setWinner(entry);
    setRevealed((prev) => new Set(prev).add(entry.id));
    setFlashKey((k) => k + 1);
    if (settingsRef.current.fireworks) setFireTrigger((k) => k + 1);
    soundRef.current?.celebrate();
  }, [setPhaseBoth]);

  /**
   * Diễn hiệu ứng quay. `getTarget` trả null khi chưa có số từ server: các ô quay mãi, có số thì
   * lùi lịch dừng sao cho ô đầu còn đủ quãng chậm dần.
   */
  const animate = useCallback(
    (getTarget: () => LuckyDrawEntry | null, onDone: (entry: LuckyDrawEntry) => void) => {
      cancelAnimationFrame(rafRef.current);
      const n = reels;
      const s = settingsRef.current;
      const total = s.spinSeconds * 1000;
      const base = flipIntervalMs(s.flipSpeed);
      const baseStops = reelStopTimes(total, n);
      const slow = Array.from({ length: n }, (_, i) => slowdownMs(total, i === n - 1));
      const cur = Array.from({ length: n }, () => Math.floor(Math.random() * 10));
      const flips = Array<number>(n).fill(0);
      const flipMs = Array<number>(n).fill(base);
      const locked = Array<boolean>(n).fill(false);
      const nextFlip = Array<number>(n).fill(0);
      let stops: number[] | null = null;
      let targetDigits: number[] = [];
      let target: LuckyDrawEntry | null = null;
      const start = performance.now();

      const step = (now: number) => {
        const el = now - start;
        if (!stops) {
          target = getTarget();
          if (target) {
            const offset = Math.max(0, el - (baseStops[0] - slow[0]));
            stops = baseStops.map((t) => t + offset);
            targetDigits = serialDigits(target.serial, n);
          }
        }
        let changed = false;
        for (let i = 0; i < n; i++) {
          if (locked[i]) continue;
          if (stops && el >= stops[i]) {
            locked[i] = true;
            cur[i] = targetDigits[i];
            changed = true;
            if (i < n - 1) soundRef.current?.tick(false);
            continue;
          }
          if (el >= nextFlip[i]) {
            const interval = stops ? flipIntervalAt(base, el, stops[i], slow[i]) : base;
            cur[i] = (cur[i] + 1) % 10;
            flips[i]++;
            flipMs[i] = interval;
            nextFlip[i] = el + interval;
            changed = true;
          }
        }
        if (changed) setView({ digits: [...cur], flips: [...flips], flipMs: [...flipMs], locked: [...locked] });
        if (target && locked.every(Boolean)) {
          soundRef.current?.tick(true);
          onDone(target);
          return;
        }
        rafRef.current = requestAnimationFrame(step);
      };
      rafRef.current = requestAnimationFrame(step);
    },
    [reels],
  );

  const spin = useCallback(async () => {
    if (!canDraw || phaseRef.current === 'spinning') return;
    const sound = soundRef.current;
    sound?.unlock();
    setError('');
    setWinner(null);
    setPhaseBoth('spinning');
    sound?.startSuspense(settingsRef.current.spinSeconds * 1000);

    let result: LuckyDrawEntry | null = null;
    animate(() => result, reveal);
    try {
      const res = await fetch('/api/admin/lucky-draw/draw', { method: 'POST', cache: 'no-store' });
      const body = (await res.json().catch(() => ({}))) as Partial<LuckyDrawEntry> & { error?: string };
      if (!res.ok || typeof body.serial !== 'number' || !body.id || !body.at || typeof body.ordinal !== 'number') {
        throw new Error(body.error || 'Không quay được số, vui lòng thử lại.');
      }
      seenRef.current.add(body.id);
      result = { id: body.id, serial: body.serial, at: body.at, isTest: Boolean(body.isTest), ordinal: body.ordinal };
      setState((prev) => ({ ...prev, draws: [result!, ...prev.draws.filter((d) => d.id !== result!.id)], remaining: Math.max(0, prev.remaining - 1) }));
    } catch (e) {
      cancelAnimationFrame(rafRef.current);
      sound?.stopSuspense();
      setView(idleView(reels));
      setPhaseBoth('idle');
      setError(e instanceof Error ? e.message : 'Không quay được số, vui lòng thử lại.');
    }
  }, [animate, canDraw, reels, reveal, setPhaseBoth]);

  // Cập nhật danh sách + cài đặt; máy khác quay thì diễn lại hiệu ứng tới số mới nhất.
  useEffect(() => {
    let stopped = false;
    const load = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch('/api/lucky-draw', { cache: 'no-store' });
        if (!res.ok || stopped) return;
        const next = (await res.json()) as LuckyDrawState;
        if (stopped) return;
        setState(next);
        if (phaseRef.current === 'spinning') return;
        const fresh = next.draws.filter((d) => !seenRef.current.has(d.id));
        if (fresh.length === 0) return;
        fresh.forEach((d) => seenRef.current.add(d.id));
        const [newest, ...older] = fresh;
        if (older.length) setRevealed((prev) => new Set([...prev, ...older.map((d) => d.id)]));
        setWinner(null);
        setPhaseBoth('spinning');
        soundRef.current?.startSuspense(settingsRef.current.spinSeconds * 1000);
        animate(() => newest, reveal);
      } catch {
        // mạng lỗi: thử lại ở lần sau
      }
    };
    const timer = setInterval(load, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [animate, reveal, setPhaseBoth]);

  useEffect(() => {
    if (!canDraw) return;
    const onKey = (e: KeyboardEvent) => {
      if (!SPIN_KEYS.has(e.key) || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      void spin();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canDraw, spin]);

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFullscreen = () => {
    soundRef.current?.unlock();
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  };

  const spinning = phase === 'spinning';
  const history = state.draws.filter((d) => revealed.has(d.id));
  const testMode = state.settings.testMode;
  const reelWidth = `min(12rem, ${Math.floor(78 / reels)}vw)`;

  return (
    <div
      className="lucky-stage motion-keep relative flex min-h-svh flex-col overflow-hidden text-ivory select-none"
      style={{ ['--spot-speed' as string]: spinning ? '0.9s' : '7s' }}
    >
      {/* Đèn rọi + nền đỏ dồn dập khi quay */}
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        <div className="lucky-spot lucky-spot-left" />
        <div className="lucky-spot lucky-spot-right" />
        {spinning && <div className="lucky-pulse absolute inset-0" />}
      </div>
      <Snowfall enabled />

      {testMode && (
        <div className="relative z-30 flex justify-center sm:pointer-events-none sm:absolute sm:inset-x-0 sm:top-0" aria-live="polite">
          <p className="w-full border-b-2 border-amber-300 bg-amber-400 px-6 sm:w-auto sm:rounded-b-2xl sm:border-x-2 py-1.5 text-center text-base font-bold tracking-[0.2em] text-ink uppercase shadow-lg shadow-amber-500/30 sm:text-xl">
            🧪 Chế độ quay thử
            <span className="block text-xs font-medium tracking-normal normal-case sm:text-sm">Kết quả không chính thức, sẽ bị xóa</span>
          </p>
        </div>
      )}

      {/* Thanh trên */}
      <div className="relative z-20 flex items-center justify-between gap-3 px-4 pt-4 sm:px-8 sm:pt-6">
        <Link href="/" className="rounded-full px-3 py-2 text-sm text-ivory/60 transition-colors hover:text-gold-light">
          ← Trang chủ
        </Link>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              soundRef.current?.unlock();
              setMuted((m) => !m);
            }}
            className="glass glass-clear grid size-12 place-items-center rounded-full !bg-ink/50 text-xl"
            aria-label={muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
            title={muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="glass glass-clear grid size-12 place-items-center rounded-full !bg-ink/50 text-xl"
            aria-label={fullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
            title={fullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
          >
            {fullscreen ? '🗗' : '⛶'}
          </button>
        </div>
      </div>

      {/* Sân khấu */}
      <main className="relative z-20 flex flex-1 flex-col items-center justify-center px-4 pb-6 text-center">
        <p className="text-sm tracking-[0.35em] text-gold/80 uppercase sm:text-base">{contestName}</p>
        <h1 className="mt-2 font-serif text-[clamp(2.2rem,7vw,5.5rem)] leading-tight font-bold text-gold-light drop-shadow-[0_0_25px_rgba(212,175,55,0.45)]">
          {state.settings.title}
        </h1>

        <div className="mt-[clamp(0.75rem,2.5vh,2rem)] flex min-h-[clamp(2.5rem,7vh,5rem)] items-center justify-center">
          {phase === 'revealed' && winner ? (
            <p key={winner.id} className="lucky-congrats font-serif text-[clamp(1rem,4.4vw,3.4rem)] font-bold tracking-wide whitespace-nowrap uppercase">
              {winner.isTest ? '✦ Số quay thử ✦' : '✦ Chúc mừng số may mắn ✦'}
            </p>
          ) : spinning ? (
            <p className="animate-pulse text-[clamp(1.2rem,3vw,2rem)] text-ivory/80">Đang quay…</p>
          ) : (
            <p className="text-[clamp(1.1rem,2.6vw,1.8rem)] text-ivory/60">
              {canDraw ? 'Bấm QUAY SỐ để tìm chủ nhân may mắn' : 'Chờ Ban tổ chức quay số…'}
            </p>
          )}
        </div>

        <div className="relative mt-[clamp(1.25rem,4.5vh,3.5rem)]">
          {phase === 'revealed' && (
            <div className="lucky-rays pointer-events-none absolute top-1/2 left-1/2 size-[140vmin] -translate-x-1/2 -translate-y-1/2" aria-hidden />
          )}
          <div
            className={`relative flex gap-[clamp(0.5rem,1.6vw,1.5rem)] ${spinning ? 'lucky-shake' : ''} ${phase === 'revealed' ? 'lucky-win' : ''}`}
            role="img"
            aria-label={winner && phase === 'revealed' ? `Số trúng ${formatLuckySerial(winner.serial, reels)}` : 'Ô số quay'}
          >
            {view.digits.map((d, i) => (
              <div
                key={i}
                className={`lucky-reel rounded-2xl p-[3px] sm:p-1 ${view.locked[i] ? 'lucky-locked' : ''}`}
                style={{ width: reelWidth }}
              >
                <div className="lucky-reel-face relative grid aspect-[3/4.2] place-items-center overflow-hidden rounded-[0.85rem]">
                  <span
                    key={view.locked[i] ? `l${i}` : view.flips[i]}
                    className={`lucky-digit font-serif leading-none font-bold tabular-nums lining-nums ${spinning && !view.locked[i] ? 'lucky-digit-flip' : ''}`}
                    style={{
                      fontSize: `calc(${reelWidth} * 0.82)`,
                      ['--flip-ms' as string]: `${Math.min(view.flipMs[i], 240)}ms`,
                    }}
                  >
                    {d}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-[clamp(1.5rem,5vh,3.5rem)] flex min-h-24 flex-col items-center gap-3">
          {canDraw ? (
            <button
              type="button"
              onClick={() => void spin()}
              disabled={spinning}
              className={`lucky-button rounded-full px-[clamp(2.5rem,6vw,4.5rem)] py-[clamp(0.9rem,2.2vh,1.4rem)] font-serif text-[clamp(1.5rem,3.4vw,2.6rem)] font-bold tracking-widest uppercase transition ${spinning ? '' : 'lucky-button-ring'}`}
            >
              {spinning ? 'Đang quay…' : phase === 'revealed' ? 'Quay tiếp' : 'Quay số'}
            </button>
          ) : null}
          {error && (
            <p role="alert" className="rounded-xl bg-red-950/70 px-4 py-2 text-lg text-red-100">
              {error}
            </p>
          )}
          <p className="text-base text-ivory/55">
            Còn {state.remaining.toLocaleString('vi-VN')} phiếu trong lồng quay
            {canDraw && <span className="hidden sm:inline"> · Phím tắt: Space / Enter</span>}
          </p>
        </div>
      </main>

      {/* Các số đã trúng */}
      {history.length > 0 && (
        <section className="relative z-20 border-t border-gold/20 bg-ink/60 px-4 py-4 backdrop-blur-sm sm:px-8">
          <h2 className="mb-3 text-center text-sm tracking-[0.25em] text-gold/80 uppercase">
            Các số đã trúng ({history.length})
          </h2>
          <ol className="no-scrollbar flex max-h-40 flex-wrap justify-center gap-2 overflow-y-auto sm:gap-3">
            {history.map((d) => {
              const isNew = winner?.id === d.id && phase === 'revealed';
              return (
                <li
                  key={d.id}
                  className={`flex items-baseline gap-2 rounded-full border px-4 py-1.5 ${isNew ? 'lucky-chip-new border-gold bg-gold/25 text-gold-light' : d.isTest ? 'border-dashed border-amber-300/60 bg-ink-soft/60 text-ivory/70' : 'border-gold/30 bg-ink-soft/80 text-ivory'}`}
                >
                  <span className={`text-xs ${d.isTest ? 'text-amber-200/80' : 'text-ivory/50'}`}>{d.isTest ? `Thử ${d.ordinal}` : `#${d.ordinal}`}</span>
                  <span className="font-serif text-2xl font-bold tabular-nums lining-nums">{formatLuckySerial(d.serial, reels)}</span>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {flashKey > 0 && <div key={flashKey} className="lucky-flash pointer-events-none fixed inset-0 z-40" aria-hidden />}
      <Fireworks trigger={fireTrigger} />
    </div>
  );
}
