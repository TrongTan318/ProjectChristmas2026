/**
 * Âm thanh trang quay số (chỉ chạy ở trình duyệt).
 * - Có nhạc admin tải lên → phát tệp đó (hồi hộp: lặp trong lúc quay; chúc mừng: phát 1 lần).
 * - Chưa có → tự tạo bằng Web Audio: trống dồn + tiếng ù dâng dần khi quay, kèn + chũm chọe khi ra số.
 * Tiếng "chốt" mỗi khi một ô số dừng luôn là âm tự tạo.
 *
 * Trình duyệt (nhất là iOS) chỉ cho phát âm thanh khi được gọi trong thao tác của người dùng, nên
 * `unlock()` phải được gọi ngay trong sự kiện bấm nút Quay.
 */

type Ctx = AudioContext;

function createContext(): Ctx | null {
  const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const C = W.AudioContext ?? W.webkitAudioContext;
  return C ? new C() : null;
}

function noiseBuffer(ctx: Ctx, seconds: number): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * seconds)), ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

export class DrawSound {
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private volume = 0.8;
  private muted = false;
  private suspenseAudio: HTMLAudioElement | null = null;
  private celebrateAudio: HTMLAudioElement | null = null;
  private rollTimer: number | null = null;
  private drone: { osc: OscillatorNode[]; gain: GainNode } | null = null;
  private fadeTimer: number | null = null;

  configure(opts: { volume: number; suspenseUrl: string | null; celebrateUrl: string | null }) {
    this.volume = Math.min(1, Math.max(0, opts.volume / 100));
    this.suspenseAudio = this.prepare(this.suspenseAudio, opts.suspenseUrl, true);
    this.celebrateAudio = this.prepare(this.celebrateAudio, opts.celebrateUrl, false);
    this.applyVolume();
  }

  private prepare(current: HTMLAudioElement | null, url: string | null, loop: boolean): HTMLAudioElement | null {
    if (!url) {
      current?.pause();
      return null;
    }
    if (current && current.dataset.src === url) return current;
    current?.pause();
    const a = new Audio(url);
    a.dataset.src = url;
    a.preload = 'auto';
    a.loop = loop;
    return a;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.applyVolume();
  }

  private get level() {
    return this.muted ? 0 : this.volume;
  }

  private applyVolume() {
    if (this.master && this.ctx) this.master.gain.setValueAtTime(this.level, this.ctx.currentTime);
    if (this.suspenseAudio) this.suspenseAudio.volume = this.level;
    if (this.celebrateAudio) this.celebrateAudio.volume = this.level;
  }

  /** Gọi trong sự kiện bấm: mở khóa Web Audio + "mồi" tệp nhạc để lát nữa được phép phát. */
  unlock() {
    if (!this.ctx) {
      this.ctx = createContext();
      if (this.ctx) {
        this.master = this.ctx.createGain();
        this.master.connect(this.ctx.destination);
        this.noise = noiseBuffer(this.ctx, 1);
      }
    }
    void this.ctx?.resume().catch(() => {});
    this.applyVolume();
    const a = this.celebrateAudio;
    if (a && a.paused) {
      // Phát rồi dừng ngay (không tiếng) để iOS ghi nhận tệp này đã được người dùng cho phép.
      a.muted = true;
      void a
        .play()
        .then(() => {
          a.pause();
          a.currentTime = 0;
          a.muted = false;
        })
        .catch(() => {
          a.muted = false;
        });
    }
  }

  // ---------- Lúc quay ----------

  startSuspense(totalMs: number) {
    this.stopSuspense(0);
    if (this.suspenseAudio) {
      const a = this.suspenseAudio;
      a.currentTime = 0;
      a.volume = this.level;
      void a.play().catch(() => this.startSynthSuspense(totalMs));
      return;
    }
    this.startSynthSuspense(totalMs);
  }

  /** Trống dồn nhanh dần + tiếng ù trầm dâng cao dần tới lúc ra số. */
  private startSynthSuspense(totalMs: number) {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const start = performance.now();
    const beat = () => {
      const elapsed = performance.now() - start;
      const p = Math.min(1, elapsed / Math.max(1, totalMs));
      this.drumHit(0.25 + 0.35 * p);
      const next = 120 - 75 * p; // 120ms → 45ms: dồn dập dần
      this.rollTimer = window.setTimeout(beat, next);
    };
    beat();

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + totalMs / 1000);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(300, ctx.currentTime);
    filter.frequency.linearRampToValueAtTime(1400, ctx.currentTime + totalMs / 1000);
    gain.connect(master);
    filter.connect(gain);
    const osc = [55, 82.4, 110.5].map((f) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(f * 2, ctx.currentTime + totalMs / 1000);
      o.connect(filter);
      o.start();
      return o;
    });
    this.drone = { osc, gain };
  }

  private drumHit(level: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800 + Math.random() * 600;
    bp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.8, 0.1);
  }

  /** Tiếng "chốt" khi một ô dừng: tiếng gõ trầm + tiếng kim loại ngắn. `final` = ô cuối (to hơn). */
  tick(final = false) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(final ? 160 : 220, t);
    o.frequency.exponentialRampToValueAtTime(50, t + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(final ? 0.9 : 0.6, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.32);

    const m = ctx.createOscillator();
    m.type = 'triangle';
    m.frequency.setValueAtTime(final ? 1760 : 1320, t);
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(0.18, t);
    mg.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    m.connect(mg).connect(this.master);
    m.start(t);
    m.stop(t + 0.2);
  }

  /** Dừng nhạc hồi hộp (giảm dần trong `fadeMs`). */
  stopSuspense(fadeMs = 250) {
    if (this.rollTimer !== null) {
      window.clearTimeout(this.rollTimer);
      this.rollTimer = null;
    }
    const ctx = this.ctx;
    if (this.drone && ctx) {
      const { osc, gain } = this.drone;
      const end = ctx.currentTime + Math.max(0.02, fadeMs / 1000);
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.forEach((o) => o.stop(end + 0.05));
      this.drone = null;
    }
    const a = this.suspenseAudio;
    if (a && !a.paused) {
      if (this.fadeTimer !== null) window.clearInterval(this.fadeTimer);
      if (fadeMs <= 0) {
        a.pause();
        return;
      }
      const startVol = a.volume;
      const started = performance.now();
      this.fadeTimer = window.setInterval(() => {
        const p = Math.min(1, (performance.now() - started) / fadeMs);
        a.volume = startVol * (1 - p);
        if (p >= 1) {
          a.pause();
          a.volume = this.level;
          if (this.fadeTimer !== null) window.clearInterval(this.fadeTimer);
          this.fadeTimer = null;
        }
      }, 40);
    }
  }

  // ---------- Ra kết quả ----------

  celebrate() {
    this.stopSuspense(300);
    this.crash();
    if (this.celebrateAudio) {
      const a = this.celebrateAudio;
      a.currentTime = 0;
      a.volume = this.level;
      void a.play().catch(() => this.fanfare());
      return;
    }
    this.fanfare();
  }

  stopAll() {
    this.stopSuspense(0);
    this.celebrateAudio?.pause();
  }

  /** Chũm chọe: nhiễu trắng lọc cao, tắt dần. */
  private crash() {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx, 2.2);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 5000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.55, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 2);
    src.connect(hp).connect(g).connect(this.master);
    src.start(t);
  }

  /** Kèn chúc mừng: nốt lên Đô–Mi–Son–Đô rồi hợp âm trưởng ngân dài. */
  private fanfare() {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t0 = ctx.currentTime + 0.05;
    const C5 = 523.25;
    const E5 = 659.25;
    const G5 = 783.99;
    const C6 = 1046.5;
    const notes: Array<[number[], number, number]> = [
      // [tần số, bắt đầu (s), độ dài (s)]
      [[C5], 0, 0.16],
      [[E5], 0.17, 0.16],
      [[G5], 0.34, 0.16],
      [[C6], 0.51, 0.3],
      [[G5], 0.85, 0.14],
      [[C5, E5, G5, C6], 1.0, 2.2],
    ];
    for (const [freqs, at, dur] of notes) {
      for (const f of freqs) this.brass(f, t0 + at, dur, freqs.length > 1 ? 0.16 : 0.28);
    }
    // Chuông leng keng phía trên hợp âm cuối.
    [2093, 2637, 3136, 4186].forEach((f, i) => this.bell(f, t0 + 1.0 + i * 0.12));
  }

  private brass(freq: number, at: number, dur: number, level: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(freq, at);
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.5;
    const vibGain = ctx.createGain();
    vibGain.gain.value = freq * 0.006;
    vib.connect(vibGain).connect(o.frequency);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(freq * 2, at);
    lp.frequency.linearRampToValueAtTime(freq * 5, at + 0.06);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + 0.03);
    g.gain.setValueAtTime(level, at + Math.max(0.04, dur - 0.08));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur + 0.25);
    o.connect(lp).connect(g).connect(this.master);
    o.start(at);
    vib.start(at);
    o.stop(at + dur + 0.3);
    vib.stop(at + dur + 0.3);
  }

  private bell(freq: number, at: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.12, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 1.4);
    o.connect(g).connect(this.master);
    o.start(at);
    o.stop(at + 1.5);
  }
}
