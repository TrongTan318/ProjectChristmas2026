'use client';

import { useEffect, useRef } from 'react';

const COLORS = ['#F3DC8A', '#D4AF37', '#FFFFFF', '#E63946', '#FF6B6B', '#2ECC71', '#FFD166', '#9AD1FF'];
const CONFETTI = ['#D4AF37', '#F3DC8A', '#E63946', '#2ECC71', '#FFFFFF', '#FF8FAB'];

interface Rocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetY: number;
  color: string;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
  glitter: boolean;
}

interface Paper {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  w: number;
  h: number;
  color: string;
  phase: number;
}

const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];

/**
 * Pháo hoa + pháo giấy kim tuyến phủ toàn màn hình (canvas, không chặn thao tác).
 * Mỗi lần `trigger` tăng: bắn 2 ống pháo giấy từ 2 góc dưới + một tràng pháo hoa trong `durationMs`.
 */
export function Fireworks({ trigger, durationMs = 9000 }: { trigger: number; durationMs?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (trigger <= 0) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = 0;
    let h = 0;
    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const rockets: Rocket[] = [];
    const sparks: Spark[] = [];
    const papers: Paper[] = [];
    const start = performance.now();
    let nextRocket = 0;
    let raf = 0;
    let last = start;

    const cannon = (fromLeft: boolean, count: number) => {
      for (let i = 0; i < count; i++) {
        const angle = (fromLeft ? -Math.PI / 3 : (-2 * Math.PI) / 3) + (Math.random() - 0.5) * 0.7;
        const speed = 11 + Math.random() * 9;
        papers.push({
          x: fromLeft ? 0 : w,
          y: h,
          vx: Math.cos(angle) * speed * (w / 1200 + 0.4),
          vy: Math.sin(angle) * speed * (h / 900 + 0.4),
          rot: Math.random() * Math.PI,
          vr: (Math.random() - 0.5) * 0.4,
          w: 6 + Math.random() * 6,
          h: 10 + Math.random() * 10,
          color: pick(CONFETTI),
          phase: Math.random() * Math.PI * 2,
        });
      }
    };

    const launch = () => {
      rockets.push({
        x: w * (0.12 + Math.random() * 0.76),
        y: h,
        vx: (Math.random() - 0.5) * 2,
        vy: -(h / 60 + Math.random() * 4),
        targetY: h * (0.12 + Math.random() * 0.35),
        color: pick(COLORS),
      });
    };

    const explode = (x: number, y: number, color: string) => {
      const n = 70 + Math.floor(Math.random() * 50);
      const ring = Math.random() < 0.35;
      const second = pick(COLORS);
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * 2 * i) / n + Math.random() * 0.05;
        const s = ring ? 4.2 + Math.random() * 0.4 : 1 + Math.random() * 5;
        const max = 55 + Math.random() * 35;
        sparks.push({
          x,
          y,
          vx: Math.cos(a) * s,
          vy: Math.sin(a) * s,
          life: max,
          max,
          color: Math.random() < 0.7 ? color : second,
          size: 1.6 + Math.random() * 1.6,
          glitter: Math.random() < 0.3,
        });
      }
    };

    cannon(true, 140);
    cannon(false, 140);
    for (let i = 0; i < 3; i++) launch();

    const frame = (now: number) => {
      const dt = Math.min(2.5, (now - last) / 16.67);
      last = now;
      const elapsed = now - start;

      if (elapsed < durationMs && now >= nextRocket) {
        launch();
        if (Math.random() < 0.35) launch();
        nextRocket = now + 280 + Math.random() * 420;
      }

      // Vệt mờ đuôi pháo: phủ lớp trong suốt thay vì xóa hẳn.
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';

      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.vy += 0.12 * dt;
        ctx.fillStyle = r.color;
        ctx.beginPath();
        ctx.arc(r.x, r.y, 2.4, 0, Math.PI * 2);
        ctx.fill();
        if (r.y <= r.targetY || r.vy >= 0) {
          explode(r.x, r.y, r.color);
          rockets.splice(i, 1);
        }
      }

      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.vx *= 0.975;
        s.vy = s.vy * 0.975 + 0.06 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.life -= dt;
        if (s.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }
        const alpha = Math.max(0, s.life / s.max);
        if (s.glitter && Math.random() < 0.4) continue;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      ctx.globalCompositeOperation = 'source-over';
      for (let i = papers.length - 1; i >= 0; i--) {
        const p = papers[i];
        p.vx *= 0.985;
        p.vy = Math.min(p.vy * 0.985 + 0.25 * dt, 3.2);
        p.phase += 0.08 * dt;
        p.x += (p.vx + Math.sin(p.phase) * 0.8) * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        if (p.y > h + 30) {
          papers.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, Math.abs(Math.cos(p.phase)) + 0.15); // lật lấp lánh
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }

      if (elapsed < durationMs || rockets.length || sparks.length || papers.length) {
        raf = requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, w, h);
      }
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      ctx.clearRect(0, 0, w, h);
    };
  }, [trigger, durationMs]);

  return <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-30 h-full w-full" aria-hidden />;
}
