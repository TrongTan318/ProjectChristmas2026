/**
 * Màn chào Giáng Sinh: cảnh đêm tuyết (cây thông bằng hạt sáng + hang đá nét vàng, vẽ trên canvas)
 * và thiệp lời chúc kính màu (cửa sổ hoa hồng bay lên mép thiệp, tuyết phủ rồi được phủi xuống đất).
 * Chuyển nguyên từ bản thử đã được duyệt; chỉ chạy trên trình duyệt, gắn vào phần tử gốc `root`
 * (markup do ChristmasGreeting dựng) và trả về hàm dọn dẹp.
 */
import type { Verse } from '@/lib/christmas-wishes';

export interface GreetingOptions {
  wishes: readonly string[];
  verses: readonly Verse[];
  /** Esc khi thiệp đang đóng: rời màn chào. */
  onDismiss: () => void;
}

interface Particle { x: number; y: number; c: string; al: number; s: number; sp: number; ph: number; sparkle: boolean; at: number }
interface Light { t: number; ph: number }
interface Garland { x1: number; y1: number; x2: number; y2: number; mx: number; my: number; at: number; lights: Light[] }
interface Bauble { x: number; y: number; r: number; c: string; at: number }
interface TreeTimeline { trunk: number; tier0: number; gap: number; len: number }
interface Tree {
  cx: number; baseY: number; h: number; w: number; top: number; fb: number; sc: number;
  parts: Particle[]; garl: Garland[]; baub: Bauble[]; tl: TreeTimeline;
  trunk: { x: number; y: number; w: number; h: number };
}
interface Nativity { s: number; left: number; top: number; front: boolean }
interface Star { x: number; y: number; size: number; at: number }
interface SkyDot { x: number; y: number; r: number; ph: number; sp: number }
interface Flake { x: number; y: number; r: number; vy: number; ph: number; a: number }
interface Burst { x: number; y: number; vx: number; vy: number; r: number; ph: number; age: number }
interface CoverFlake { x: number; y: number; r: number; a: number; tw: boolean; ph: number; j: number }
interface FallFlake { x: number; y: number; r: number; a: number; vx: number; vy: number; tw: boolean; ph: number; gy: number; land: number }
interface Glit { x: number; y: number; sp: number; ph: number; s: number }
type CapPoint = [number, number, number];
type DustState = 'idle' | 'cover' | 'in' | 'brush' | 'clear';

const GOLD = '#e8c56a';
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOut = (p: number) => 1 - Math.pow(1 - p, 3);
const easeBack = (p: number) => {
  const c = 1.9;
  return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2);
};
const f1 = (v: number) => v.toFixed(1);

// Hang đá: toạ độ riêng 1000 x 800, mặt đất ở y = 800
const NAT = {
  roof: 'M40,340 L500,80 L960,340 L905,352 L500,138 L95,352 Z',
  posts: 'M150,350 L150,800 M850,350 L850,800 M150,455 L245,352 M850,455 L755,352',
  manger: 'M392,640 L608,640 L586,700 L414,700 Z M430,700 L404,800 M570,700 L596,800 M420,750 L580,750',
  straw: 'M404,640 L388,622 M432,640 L426,616 M470,640 L474,620 M540,640 L548,618 M574,640 L588,620 M600,640 L616,626',
  baby: 'M572,624 A72,22 0 1 0 428,624 A72,22 0 1 0 572,624 Z M458,612 A18,18 0 1 0 422,612 A18,18 0 1 0 458,612 Z',
  mary: 'M292,468 C318,462 340,478 344,505 C346,520 342,532 336,540 L362,575 L352,592 C366,640 372,700 360,800 L215,800 C228,720 236,640 246,580 C252,520 262,478 292,468 Z',
  maryIn: 'M298,480 C316,482 326,494 328,508 M352,592 L338,600',
  joseph: 'M700,420 C678,420 664,438 664,460 C664,476 670,488 680,494 L660,520 C650,600 648,700 640,800 L770,800 C768,700 765,600 760,540 L782,522 L772,506 C745,500 730,490 728,468 C728,438 718,420 700,420 Z',
  staff: 'M790,800 L790,452 C790,432 806,426 813,438',
  josephIn: 'M672,482 C678,500 692,506 704,500',
} as const;
type NatKey = keyof typeof NAT;

const TL = { trunk: 0.6, tier0: 0.8, gap: 0.62, len: 0.85, stable: [0, 2], fig: [1, 2.8], fill: [2.3, 3.2], star: 3.3, beam: [3.7, 4.5], halo: [4.3, 5], bubble: 5.1 } as const;
// Độ trôi (px) của từng lớp khi chuột ở mép màn hình: lớp càng gần càng trôi nhiều
const DEPTH = { sky: [8, 5], back: [20, 9], nat: [13, 6], front: [30, 12], ground: [6, 2], flake: [38, 15] } as const;
type Depth = readonly [number, number];
const FIT: ReadonlyArray<readonly [number, number]> = [[17, 1.65], [16.5, 1.6], [16, 1.6], [15.5, 1.55], [15, 1.55], [15, 1.5], [14.5, 1.5], [14, 1.45]];
const FX_T = 1900;

export function mountGreeting(root: HTMLElement, opts: GreetingOptions): () => void {
  const q = <T extends Element>(name: string): T => {
    const el = root.querySelector<T>(`[data-g="${name}"]`);
    if (!el) throw new Error(`Thiếu phần tử ${name}`);
    return el;
  };
  const cv = q<HTMLCanvasElement>('cv');
  const hit = q<HTMLButtonElement>('hit');
  const bubble = q<HTMLButtonElement>('bubble');
  const modal = q<HTMLDivElement>('modal');
  const gift = q<HTMLDivElement>('gift');
  const card = q<HTMLDivElement>('card');
  const embEl = q<HTMLDivElement>('embfly');
  const art = q<SVGSVGElement>('art');
  const dustCv = q<HTMLCanvasElement>('dust');
  const wishEl = q<HTMLParagraphElement>('wish');
  const verseEl = q<HTMLParagraphElement>('verse');
  const refEl = q<HTMLParagraphElement>('ref');
  const moreBtn = q<HTMLButtonElement>('more');
  const closeBtn = q<HTMLButtonElement>('close');
  const rose = q<SVGSVGElement>('rose');
  const meas = q<SVGGElement>('meas');
  const ctxOrNull = cv.getContext('2d');
  const dctxOrNull = dustCv.getContext('2d');
  if (!ctxOrNull || !dctxOrNull) return () => {};
  const ctx: CanvasRenderingContext2D = ctxOrNull;
  const dctx: CanvasRenderingContext2D = dctxOrNull;

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
    return id;
  };
  const cancel = (id: number) => {
    clearTimeout(id);
    timers.delete(id);
  };
  const listeners: Array<() => void> = [];
  const on = <K extends keyof WindowEventMap>(target: Window, type: K, fn: (e: WindowEventMap[K]) => void) => {
    target.addEventListener(type, fn);
    listeners.push(() => target.removeEventListener(type, fn));
  };
  const onEl = (target: EventTarget, type: string, fn: (e: Event) => void) => {
    target.addEventListener(type, fn);
    listeners.push(() => target.removeEventListener(type, fn));
  };

  const P = {} as Record<NatKey, Path2D>;
  const LEN = {} as Record<NatKey, number>;
  for (const k of Object.keys(NAT) as NatKey[]) {
    P[k] = new Path2D(NAT[k]);
    const e = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    e.setAttribute('d', NAT[k]);
    meas.appendChild(e);
    LEN[k] = Math.ceil(e.getTotalLength()) + 2;
  }

  let W = 0, H = 0, DPR = 1, gy = 0, amp = 0;
  let trees: Tree[] = [];
  let nat: Nativity = { s: 1, left: 0, top: 0, front: false };
  let star: Star = { x: 0, y: 0, size: 14, at: TL.star };
  let sky: SkyDot[] = [];
  let flakes: Flake[] = [];
  let burst: Burst[] = [];
  let t0 = performance.now(), last = t0, cardOpen = false, bubbleShown = false, frameId = 0, alive = true;
  // Lia chuột: tx,ty là đích (-1..1), px,py đuổi theo cho mượt
  let tx = 0, ty = 0, px = 0, py = 0;
  if (!reduce) {
    on(window, 'pointermove', (e) => {
      tx = (e.clientX / W) * 2 - 1;
      ty = (e.clientY / H) * 2 - 1;
    });
    onEl(document, 'pointerleave', () => { tx = 0; ty = 0; });
    on(window, 'blur', () => { tx = 0; ty = 0; });
  }

  function makeTree(cx: number, baseY: number, h: number, w: number, tiers: number, count: number): Tree {
    const tl = TL;
    const fb = baseY - h * 0.06, top = baseY - h * 0.94, fh = fb - top, sc = Math.max(0.7, Math.min(1.25, h / 520));
    const hw = (u: number) => {
      const i = Math.min(tiers - 1, Math.floor(u * tiers)), f = u * tiers - i;
      return (w / 2) * u * (0.8 + 0.2 * f);
    };
    const tStart = (kb: number) => tl.tier0 + kb * tl.gap;
    const parts: Particle[] = [];
    for (let n = 0; n < count; n++) {
      const u = Math.sqrt(Math.random()), i = Math.min(tiers - 1, Math.floor(u * tiers)), kb = tiers - 1 - i;
      const sx = Math.random() * 2 - 1, x = cx + Math.sign(sx) * Math.pow(Math.abs(sx), 0.85) * hw(u), y = top + u * fh;
      const r = Math.random();
      let c: string, al: number;
      if (r < 0.7) { c = `hsl(${rnd(155, 175) | 0},${rnd(40, 62) | 0}%,${rnd(48, 70) | 0}%)`; al = rnd(0.45, 0.95); }
      else if (r < 0.9) { c = '#e6fff6'; al = rnd(0.5, 1); }
      else { c = `hsl(${rnd(38, 50) | 0},90%,${rnd(62, 78) | 0}%)`; al = rnd(0.6, 1); }
      parts.push({ x, y, c, al, s: rnd(0.7, 1.9) * sc, sp: rnd(1.2, 3.6), ph: rnd(0, 6.3), sparkle: Math.random() < 0.035, at: tStart(kb) + 0.12 + Math.random() * tl.len * 0.75 });
    }
    const garl: Garland[] = [], baub: Bauble[] = [];
    for (let i = 0; i < tiers; i++) {
      const kb = tiers - 1 - i, u = (i + 0.82) / tiers, y = top + u * fh, half = hw(u) * 0.97, dir = i % 2 ? 1 : -1, sl = fh * 0.03 * dir;
      const g: Garland = { x1: cx - half, y1: y + sl, x2: cx + half, y2: y - sl, mx: cx, my: y + fh * 0.025, at: tStart(kb), lights: [] };
      for (let k = 1; k < 11; k++) g.lights.push({ t: k / 11 + rnd(-0.03, 0.03), ph: rnd(0, 6.3) });
      garl.push(g);
      const nb = i === 0 ? 1 : 2 + ((Math.random() * 2) | 0);
      for (let k = 0; k < nb; k++) {
        const uu = (i + rnd(0.3, 0.7)) / tiers, yy = top + uu * fh, xx = cx + rnd(-0.7, 0.7) * hw(uu);
        baub.push({ x: xx, y: yy, r: rnd(2.4, 3.8) * sc, c: ['#f2a1b8', '#9ec9ff', '#f3d27a', '#fff1d6', '#c8a2ff'][(Math.random() * 5) | 0], at: tStart(kb) + tl.len * 0.8 });
      }
    }
    return { cx, baseY, h, w, top, fb, parts, garl, baub, tl, sc, trunk: { x: cx - w * 0.035, y: fb - 2, w: w * 0.07, h: baseY - fb + 2 } };
  }

  const newFlake = (any: boolean): Flake => ({ x: Math.random() * W, y: any ? Math.random() * H : -10, r: rnd(0.7, 2.2), vy: rnd(14, 34), ph: rnd(0, 6.3), a: rnd(0.35, 0.8) });

  function build() {
    DPR = Math.min(2, devicePixelRatio || 1);
    W = innerWidth;
    H = innerHeight;
    cv.width = Math.round(W * DPR);
    cv.height = Math.round(H * DPR);
    const small = W < 600, portrait = W < H, topM = small ? 80 : 96;
    gy = H * (portrait ? 0.8 : 0.84);
    amp = Math.min(14, H * 0.016);
    const s = Math.min(((portrait ? 0.9 : 0.56) * W) / 1000, (gy - topM) / 930), nw = 1000 * s, nh = 800 * s;
    nat = { s, left: W / 2 - 500 * s, top: gy + 6 - 800 * s, front: portrait };
    let tw: number, off: number;
    if (portrait) { tw = W * 0.25; off = W / 2 - tw / 2 - 4; }
    else { tw = Math.min(nh * 0.8 * 0.62, W / 2 - 0.36 * nw - 8); off = Math.min(nw / 2 + tw * 0.2, W / 2 - tw / 2 - 6); }
    const th = tw / 0.62;
    trees = [-1, 1].map((d) => makeTree(W / 2 + d * off, gy + 4, th, tw, 4, small ? 1100 : 2200));
    star = { x: W / 2, y: nat.top - 60 * s, size: Math.max(14, 52 * s), at: TL.star };
    sky = [];
    const ns = small ? 90 : 160;
    for (let i = 0; i < ns; i++) sky.push({ x: Math.random() * W, y: Math.random() * gy * 0.92, r: rnd(0.3, 1.1), ph: rnd(0, 6.3), sp: rnd(0.6, 2) });
    const nf = small ? 45 : 90;
    if (flakes.length !== nf) { flakes = []; for (let i = 0; i < nf; i++) flakes.push(newFlake(true)); }
    place();
  }

  function place() {
    const x0 = Math.min(trees[0].cx - trees[0].w / 2, nat.left);
    const x1 = Math.max(trees[1].cx + trees[1].w / 2, nat.left + 1000 * nat.s);
    const y0 = star.y - star.size * 1.2, y1 = gy;
    Object.assign(hit.style, { left: x0 + 'px', top: y0 + 'px', width: x1 - x0 + 'px', height: y1 - y0 + 'px' });
    const bw = bubble.offsetWidth || 220, bh = bubble.offsetHeight || 60;
    let bx = star.x + star.size * 1.4, by = star.y - bh * 0.4;
    bx = Math.max(10, Math.min(W - bw - 10, bx));
    by = Math.max(10, Math.min(H - bh - 10, by));
    bubble.style.left = bx + 'px';
    bubble.style.top = by + 'px';
  }

  function drawStar(x: number, y: number, size: number, k: number, time: number) {
    if (k <= 0) return;
    const pulse = 0.85 + 0.15 * Math.sin(time * 2.2);
    const g = ctx.createRadialGradient(x, y, 0, x, y, size * 4.2);
    g.addColorStop(0, `rgba(255,240,190,${0.45 * k * pulse})`);
    g.addColorStop(1, 'rgba(255,240,190,0)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, size * 4.2, 0, 7);
    ctx.fill();
    const L = [1.05, 0.8, 1.9, 0.8], s = size * Math.min(k, 1.15);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 4, len = (i % 2 ? 0.42 : L[i / 2]) * s;
      ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      const b = a + Math.PI / 8;
      ctx.lineTo(x + Math.cos(b) * s * 0.24, y + Math.sin(b) * s * 0.24);
    }
    ctx.closePath();
    const f = ctx.createRadialGradient(x, y, 0, x, y, s * 1.2);
    f.addColorStop(0, '#fffdf4');
    f.addColorStop(0.45, '#ffe9a8');
    f.addColorStop(1, GOLD);
    ctx.fillStyle = f;
    ctx.shadowColor = 'rgba(255,226,150,.9)';
    ctx.shadowBlur = 14;
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  function drawTree(tr: Tree, t: number, time: number) {
    const tl = tr.tl, ta = clamp01((t - tl.trunk) / 0.35);
    if (ta > 0) {
      ctx.globalAlpha = ta;
      ctx.fillStyle = '#5b3e27';
      ctx.fillRect(tr.trunk.x, tr.trunk.y + tr.trunk.h * (1 - ta), tr.trunk.w, tr.trunk.h * ta);
    }
    for (const p of tr.parts) {
      const a = clamp01((t - p.at) / 0.35);
      if (a === 0) continue;
      const tw = 0.62 + 0.38 * Math.sin(time * p.sp + p.ph);
      ctx.globalAlpha = p.al * a * tw;
      ctx.fillStyle = p.c;
      const s = p.s * (2.2 - 1.2 * a);
      if (p.sparkle) {
        ctx.fillRect(p.x - s * 1.8, p.y - 0.4, s * 3.6, 0.8);
        ctx.fillRect(p.x - 0.4, p.y - s * 1.8, 0.8, s * 3.6);
      } else ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.lineWidth = 1.3 * tr.sc;
    ctx.strokeStyle = GOLD;
    for (const g of tr.garl) {
      const gp = easeOut(clamp01((t - g.at) / 0.5));
      if (gp === 0) continue;
      const len = (g.x2 - g.x1) * 1.04;
      ctx.globalAlpha = 0.9;
      ctx.setLineDash([len * gp, len * 2]);
      ctx.shadowColor = 'rgba(232,197,106,.8)';
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.moveTo(g.x1, g.y1);
      ctx.quadraticCurveTo(g.mx, g.my, g.x2, g.y2);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.setLineDash([]);
      for (const l of g.lights) {
        if (l.t > gp) continue;
        const u = l.t;
        const x = (1 - u) * (1 - u) * g.x1 + 2 * u * (1 - u) * g.mx + u * u * g.x2;
        const y = (1 - u) * (1 - u) * g.y1 + 2 * u * (1 - u) * g.my + u * u * g.y2;
        ctx.globalAlpha = 0.55 + 0.45 * Math.sin(time * 3 + l.ph);
        ctx.fillStyle = '#fff3c4';
        ctx.beginPath();
        ctx.arc(x, y, 1.5 * tr.sc, 0, 7);
        ctx.fill();
      }
    }
    ctx.lineWidth = 1.2 * tr.sc;
    for (const b of tr.baub) {
      const a = easeBack(clamp01((t - b.at) / 0.45));
      if (a <= 0) continue;
      ctx.globalAlpha = Math.min(1, a);
      ctx.strokeStyle = b.c;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * a, 0, 7);
      ctx.stroke();
    }
  }

  function seg(path: NatKey, a: number, b: number, t: number) {
    const p = easeOut(clamp01((t - a) / (b - a)));
    if (p === 0) return;
    ctx.setLineDash(p < 1 ? [LEN[path] * p, LEN[path]] : []);
    ctx.stroke(P[path]);
    ctx.setLineDash([]);
  }

  function drawNat(t: number, time: number) {
    const n = nat, tl = TL, s = n.s;
    ctx.save();
    ctx.translate(n.left, n.top);
    ctx.scale(s, s);
    const bp = clamp01((t - tl.beam[0]) / (tl.beam[1] - tl.beam[0]));
    if (bp > 0) {
      const yb = -40 + 650 * easeOut(bp), g = ctx.createLinearGradient(0, -40, 0, yb);
      g.addColorStop(0, 'rgba(255,236,180,.26)');
      g.addColorStop(1, 'rgba(255,236,180,.03)');
      ctx.globalAlpha = 1;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(492, -40);
      ctx.lineTo(508, -40);
      ctx.lineTo(500 + 150 * bp, yb);
      ctx.lineTo(500 - 150 * bp, yb);
      ctx.closePath();
      ctx.fill();
    }
    const fa = clamp01((t - tl.fill[0]) / (tl.fill[1] - tl.fill[0]));
    ctx.globalAlpha = 1;
    if (fa > 0) {
      ctx.fillStyle = `rgba(9,24,32,${0.6 * fa})`;
      ctx.fill(P.roof);
      ctx.fillStyle = `rgba(9,24,32,${0.92 * fa})`;
      ctx.fill(P.mary);
      ctx.fill(P.joseph);
      ctx.fillStyle = `rgba(255,244,214,${0.16 * fa})`;
      ctx.fill(P.baby);
    }
    const hp = clamp01((t - tl.halo[0]) / (tl.halo[1] - tl.halo[0]));
    if (hp > 0) {
      const pulse = 0.8 + 0.2 * Math.sin(time * 2), g = ctx.createRadialGradient(440, 612, 0, 440, 612, 90);
      g.addColorStop(0, `rgba(255,236,170,${0.7 * hp * pulse})`);
      g.addColorStop(1, 'rgba(255,236,170,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(440, 612, 90, 0, 7);
      ctx.fill();
      ctx.fillStyle = `rgba(255,248,226,${0.45 * hp})`;
      ctx.fill(P.baby);
    }
    ctx.strokeStyle = GOLD;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(232,197,106,.75)';
    ctx.shadowBlur = 8;
    ctx.lineWidth = 3.2 / Math.max(0.5, s * 2.2) + 1.6;
    seg('roof', tl.stable[0], tl.stable[1] * 0.7, t);
    seg('posts', tl.stable[0] + 0.4, tl.stable[1], t);
    seg('manger', tl.fig[0], tl.fig[0] + 1, t);
    seg('straw', tl.fig[0] + 0.6, tl.fig[0] + 1.2, t);
    seg('mary', tl.fig[0] + 0.3, tl.fig[1], t);
    seg('maryIn', tl.fig[1] - 0.4, tl.fig[1], t);
    seg('joseph', tl.fig[0] + 0.5, tl.fig[1], t);
    seg('staff', tl.fig[0] + 0.9, tl.fig[1], t);
    seg('josephIn', tl.fig[1] - 0.4, tl.fig[1], t);
    seg('baby', tl.fig[1] - 0.6, tl.fig[1] + 0.3, t);
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  function drawGround() {
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.moveTo(-40, H + 20);
    for (let x = -40; x <= W + 60; x += 20) ctx.lineTo(x, gy + Math.sin((x / W) * Math.PI * 2.4 + 0.6) * amp + Math.sin((x / W) * Math.PI * 6) * amp * 0.3);
    ctx.lineTo(W + 60, H + 20);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, gy - amp, 0, H);
    g.addColorStop(0, '#f4f8fc');
    g.addColorStop(1, '#bfcddb');
    ctx.fillStyle = g;
    ctx.fill();
  }

  function spawnBurst(n: number) {
    const src: Particle[] = [];
    for (const tr of trees) for (const p of tr.parts) src.push(p);
    for (let i = 0; i < n; i++) {
      const p = src[(Math.random() * src.length) | 0];
      burst.push({ x: p.x, y: p.y, vx: rnd(-18, 18), vy: rnd(-40, 6), r: rnd(0.8, 2.6), ph: rnd(0, 6.3), age: 0 });
    }
    for (let i = 0; i < 40; i++) {
      const a = rnd(0, 6.3), v = rnd(30, 110);
      burst.push({ x: star.x, y: star.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 20, r: rnd(0.8, 2.2), ph: rnd(0, 6.3), age: 0 });
    }
  }

  function frame(now: number) {
    if (!alive) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = reduce ? 99 : (now - t0) / 1000, time = now / 1000;
    const k = Math.min(1, dt * 3.5);
    px += (tx - px) * k;
    py += (ty - py) * k;
    const L = (d: Depth) => ctx.setTransform(DPR, 0, 0, DPR, -px * d[0] * DPR, -py * d[1] * DPR);
    const treeD = nat.front ? DEPTH.front : DEPTH.back, starD = DEPTH.nat;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    L(DEPTH.sky);
    for (const s of sky) {
      ctx.globalAlpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(time * s.sp + s.ph));
      ctx.fillStyle = '#dff3ff';
      ctx.fillRect(s.x, s.y, s.r * 2, s.r * 2);
    }
    if (nat.front) { L(DEPTH.nat); drawNat(t, time); }
    L(treeD);
    for (const tr of trees) drawTree(tr, t, time);
    if (!nat.front) { L(DEPTH.nat); drawNat(t, time); }
    L(starD);
    ctx.globalAlpha = 1;
    drawStar(star.x, star.y, star.size, easeBack(clamp01((t - star.at) / 0.7)), time);
    L(DEPTH.ground);
    drawGround();
    const off = `${(-px * starD[0]).toFixed(1)}px ${(-py * starD[1]).toFixed(1)}px`;
    bubble.style.translate = off;
    hit.style.translate = off;
    L(DEPTH.flake);
    ctx.fillStyle = '#ffffff';
    for (const f of flakes) {
      f.y += f.vy * dt;
      f.x += Math.sin(time * 0.8 + f.ph) * 12 * dt;
      if (f.y > H + 10) Object.assign(f, newFlake(false));
      ctx.globalAlpha = f.a;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, 7);
      ctx.fill();
    }
    L(treeD);
    for (let i = burst.length - 1; i >= 0; i--) {
      const b = burst[i];
      b.age += dt;
      b.vy = Math.min(70, b.vy + 46 * dt);
      b.vx *= 0.985;
      b.x += (b.vx + Math.sin(time * 2 + b.ph) * 10) * dt;
      b.y += b.vy * dt;
      const life = b.y > gy ? Math.max(0, 1 - (b.y - gy) / 30) : Math.min(1, 5.5 - b.age);
      if (life <= 0) { burst.splice(i, 1); continue; }
      const tw = 0.55 + 0.45 * Math.sin(time * 9 + b.ph);
      ctx.globalAlpha = life * tw;
      ctx.shadowColor = 'rgba(255,255,255,.9)';
      ctx.shadowBlur = b.r > 1.8 ? 6 : 0;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, 7);
      ctx.fill();
      if (b.r > 1.9) {
        ctx.fillRect(b.x - b.r * 2.4, b.y - 0.35, b.r * 4.8, 0.7);
        ctx.fillRect(b.x - 0.35, b.y - b.r * 2.4, 0.7, b.r * 4.8);
      }
      ctx.shadowBlur = 0;
    }
    const want = !cardOpen && t > TL.bubble;
    if (want !== bubbleShown) {
      bubbleShown = want;
      bubble.classList.toggle('show', want);
      if (want) place();
    }
    frameId = requestAnimationFrame(frame);
  }

  /* ===== THIỆP ===== */
  const wi: number[] = [], vi: number[] = [];
  const bag = (arr: number[], n: number): number => {
    if (!arr.length) {
      for (let i = 0; i < n; i++) arr.push(i);
      for (let i = n - 1; i > 0; i--) {
        const j = (Math.random() * (i + 1)) | 0;
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
    }
    return arr.pop() ?? 0;
  };
  const cssNum = (el: Element, p: string) => parseFloat(getComputedStyle(el).getPropertyValue(p)) || 0;
  /* chỉ huỷ hiệu ứng do JS tạo; giữ hiệu ứng CSS (sao nhũ nhấp nháy, nhũ tiêu đề, tâm hoa hồng) */
  const stopFx = () =>
    gift.getAnimations({ subtree: true }).forEach((a) => {
      if (!('animationName' in a) && !('transitionProperty' in a)) a.cancel();
    });
  /* ngôi sao 8 cánh */
  function starPath(cx: number, cy: number, s: number, L: number[]) {
    let d = '';
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 4, len = (i % 2 ? 0.42 : L[i / 2]) * s, b = a + Math.PI / 8;
      d += (i ? 'L' : 'M') + f1(cx + Math.cos(a) * len) + ' ' + f1(cy + Math.sin(a) * len) + 'L' + f1(cx + Math.cos(b) * s * 0.24) + ' ' + f1(cy + Math.sin(b) * s * 0.24);
    }
    return d + 'Z';
  }
  {
    // cửa sổ hoa hồng 12 cánh
    const C = ['#2f8f86', '#d9a441', '#5e7fa0', '#efe3c6'];
    let s = `<defs><radialGradient id="xg-rws"><stop offset="0" stop-color="#fffdf4"/><stop offset=".5" stop-color="#ffe9a8"/><stop offset="1" stop-color="#e8c56a"/></radialGradient></defs><circle cx="44" cy="44" r="43" fill="#0c2422" stroke="#c99a3c" stroke-width="2"/>`;
    for (let i = 0; i < 12; i++)
      s += `<g class="pt"><ellipse transform="rotate(${i * 30} 44 44)" cx="44" cy="22.5" rx="6.6" ry="12.5" fill="${C[i % 4]}" stroke="#c99a3c" stroke-width="1"/><circle transform="rotate(${i * 30 + 15} 44 44)" cx="44" cy="5.8" r="4.2" fill="${C[(i + 2) % 4]}" stroke="#c99a3c" stroke-width=".9"/></g>`;
    s += `<circle cx="44" cy="44" r="10.5" fill="#0c2422" stroke="#c99a3c" stroke-width="1.4"/><path class="ctr" d="${starPath(44, 44, 8.6, [1, 1, 1, 1])}" fill="url(#xg-rws)"/>`;
    rose.innerHTML = s;
  }
  /* hoa huệ Đức Mẹ (gốc ở 0,0, nở về phía -y) và lá */
  const lily = (x: number, y: number, ang: number, k: number, fill: string) =>
    `<g transform="translate(${f1(x)} ${f1(y)}) rotate(${f1(ang)}) scale(${k.toFixed(3)})" fill="${fill}" stroke="#b8862b" stroke-width="${f1(0.9 / k)}" stroke-linejoin="round"><path d="M0 0C-5 -4 -9 -11 -11 -19C-7 -16 -3.5 -13.5 0 -10C3.5 -13.5 7 -16 11 -19C9 -11 5 -4 0 0Z"/><path d="M0 0C-1.8 -7 -1.8 -14 0 -21C1.8 -14 1.8 -7 0 0Z"/></g>`;
  const leaf = (x: number, y: number, ang: number, k: number, fill: string) =>
    `<path d="M0 0C3 -3 8 -3.6 12 0C8 3.6 3 3 0 0Z" transform="translate(${f1(x)} ${f1(y)}) rotate(${f1(ang)}) scale(${k.toFixed(3)})" fill="${fill}" stroke="#b8862b" stroke-width="${f1(0.6 / k)}"/>`;
  function vine(pts: Array<[number, number]>, bs: number) {
    let o = `<path d="${pts.map((p, i) => (i ? 'L' : 'M') + f1(p[0]) + ' ' + f1(p[1])).join('')}" fill="none" stroke="#d9b45f" stroke-width="${f1(1.4 * bs)}" stroke-linecap="round"/>`;
    const n = pts.length - 1;
    [0.28, 0.52, 0.76].forEach((f, j) => {
      const i = Math.round(f * n), a = pts[i - 1], b = pts[i + 1], ang = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
      o += leaf(pts[i][0], pts[i][1], ang + (j % 2 ? 38 : -38), bs * 1.1, '#2f8f86');
    });
    const a = pts[n - 2], b = pts[n];
    return o + lily(b[0], b[1], (Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180) / Math.PI, bs * 1.05, '#f6eedc');
  }
  /* dây leo hoa huệ hai bên cửa sổ hoa hồng + hoa văn uốn lượn hai góc dưới, theo đúng kích thước thiệp */
  function decorate() {
    const W2 = card.offsetWidth, H2 = card.offsetHeight, bs = cssNum(gift, '--bs') || 1;
    art.setAttribute('viewBox', `0 0 ${W2} ${H2}`);
    let o = '';
    const y = Math.max(24, 30 * bs), x0 = 44 * bs + 7, x1 = Math.min(W2 / 2 - 86, x0 + 100 * bs);
    if (x1 > x0 + 30)
      for (const sd of [-1, 1]) {
        const N = 30, pts: Array<[number, number]> = [];
        for (let i = 0; i <= N; i++) {
          const f = i / N;
          pts.push([W2 / 2 + sd * (x0 + (x1 - x0) * f), y + 2.4 * bs * Math.sin(f * Math.PI * 3) - 7 * bs * f * f * f]);
        }
        o += vine(pts, bs);
      }
    const k = bs * 0.9;
    const g = `<g fill="none" stroke="#d9b45f" stroke-width="${f1(1.3 / k)}" stroke-linecap="round"><path d="M3 -3C3 -20 8 -32 4 -46C2 -53 9 -57 12 -52C14 -49 11 -46 9 -48"/><path d="M3 -3C20 -3 32 -8 46 -4C53 -2 57 -9 52 -12C49 -14 46 -11 48 -9"/><path d="M5 -5C12 -12 16 -16 24 -18"/></g><circle cx="27" cy="-19" r="2.3" fill="#e9c77a"/><circle cx="14" cy="-7" r="1.3" fill="#e9c77a"/><circle cx="7" cy="-14" r="1.3" fill="#e9c77a"/>`;
    o += `<g transform="translate(15 ${H2 - 15}) scale(${k.toFixed(3)})">${g}</g><g transform="translate(${W2 - 15} ${H2 - 15}) scale(${(-k).toFixed(3)} ${k.toFixed(3)})">${g}</g>`;
    art.innerHTML = o;
  }

  /* ===== TUYẾT PHỦ THIỆP =====
     cover: thiệp phủ kín tuyết · brush: một đường phủi chạy từ trên xuống, tuyết bong ra, rơi xuống tận mặt đất
     rồi tan · clear: chỉ còn lớp tuyết mỏng đọng trên mép thiệp, lấp lánh · in: phủ tuyết nhanh khi đổi lời chúc. */
  const D = {
    state: 'idle' as DustState, cover: [] as CoverFlake[], fall: [] as FallFlake[], cap: [] as CapPoint[][], glit: [] as Glit[],
    veil: 0, sweep: 0, t0: 0, dur: 0, last: 0, raf: 0, ox: 0, oy: 0, dw: 0, dh: 0, dpr: 1,
    rect: { x: 0, y: 0, w: 0, h: 0 }, shone: false, timer: 0, bt: 0,
  };
  const FLAKE = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const g = c.getContext('2d');
    if (g) {
      const r = g.createRadialGradient(8, 8, 0, 8, 8, 8);
      r.addColorStop(0, 'rgba(255,255,255,1)');
      r.addColorStop(0.45, 'rgba(255,255,255,.9)');
      r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r;
      g.fillRect(0, 0, 16, 16);
    }
    return c;
  })();
  function layoutDust() {
    const dpr = Math.min(2, devicePixelRatio || 1), w = innerWidth, h = innerHeight;
    if (D.dw !== w || D.dh !== h || D.dpr !== dpr) {
      D.dw = w; D.dh = h; D.dpr = dpr;
      dustCv.width = Math.round(w * dpr);
      dustCv.height = Math.round(h * dpr);
      dustCv.style.width = w + 'px';
      dustCv.style.height = h + 'px';
    }
    D.ox = gift.offsetLeft;
    D.oy = gift.offsetTop;
    dustCv.style.left = -D.ox + 'px';
    dustCv.style.top = -D.oy + 'px';
    D.rect = { x: D.ox, y: D.oy, w: card.offsetWidth, h: card.offsetHeight };
    makeCap();
    if (D.state === 'cover' || D.state === 'in') makeCover();
  }
  function makeCap() {
    const { x, y, w } = D.rect, bs = cssNum(gift, '--bs') || 1, cx = x + w / 2, gap = 42 * bs, ph = [rnd(0, 6), rnd(0, 6), rnd(0, 6)];
    D.cap = [];
    D.glit = [];
    for (const [a, b] of [[x + 9, cx - gap], [cx + gap, x + w - 9]]) {
      if (b - a < 24) continue;
      const n = Math.max(8, Math.round((b - a) / 4)), pts: CapPoint[] = [];
      for (let i = 0; i <= n; i++) {
        const px2 = a + ((b - a) * i) / n, taper = Math.sqrt(Math.min(1, Math.min(px2 - a, b - px2) / 18));
        const roseK = Math.exp(-Math.pow(Math.min(Math.abs(px2 - cx + gap), Math.abs(px2 - cx - gap)) / 16, 2));
        const up = bs * (4.2 + 2 * Math.sin(px2 * 0.09 + ph[0]) + 1.3 * Math.sin(px2 * 0.23 + ph[1])) * taper + roseK * 6 * bs;
        const dn = bs * (2.2 + 1.5 * Math.sin(px2 * 0.13 + ph[2]) + (Math.sin(px2 * 0.31 + ph[0]) > 0.8 ? 3.2 : 0)) * taper + roseK * 2 * bs;
        pts.push([px2, y - up, y + dn]);
      }
      D.cap.push(pts);
      for (let i = 1; i < pts.length - 1; i += 2)
        if (Math.random() < 0.5) {
          const p = pts[i];
          D.glit.push({ x: p[0], y: p[1] + (p[2] - p[1]) * rnd(0.15, 0.6), sp: rnd(1.2, 3), ph: rnd(0, 6.3), s: rnd(2.5, 4.5) });
        }
    }
  }
  function makeCover() {
    const { x, y, w, h } = D.rect, small = innerWidth < 600;
    const n = Math.round(Math.min(small ? 1500 : 2600, Math.max(700, (w * h) / (small ? 220 : 160))));
    D.cover = [];
    for (let i = 0; i < n; i++) {
      const u = Math.pow(Math.random(), 1.3), big = Math.random() < 0.06;
      D.cover.push({ x: x + 6 + Math.random() * (w - 12), y: y + 4 + u * (h - 8), r: big ? rnd(2.2, 3.8) : rnd(0.6, 1.7), a: rnd(0.55, 1), tw: Math.random() < 0.05, ph: rnd(0, 6.3), j: rnd(0, 36) });
    }
  }
  function star4(x: number, y: number, s: number, a: number) {
    dctx.globalAlpha = a;
    dctx.fillStyle = '#fffbea';
    dctx.fillRect(x - s, y - 0.5, s * 2, 1);
    dctx.fillRect(x - 0.5, y - s, 1, s * 2);
    dctx.beginPath();
    dctx.arc(x, y, 1.1, 0, 7);
    dctx.fill();
  }
  function drawCap(time: number) {
    const c = dctx, top = D.rect.y;
    for (const pts of D.cap) {
      const shape = (off: number) => {
        c.beginPath();
        pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
        for (let i = pts.length - 1; i >= 0; i--) c.lineTo(pts[i][0], pts[i][2] + off);
        c.closePath();
      };
      c.globalAlpha = 1;
      shape(1.8);
      c.fillStyle = 'rgba(0,18,22,.38)';
      c.fill();
      shape(0);
      const g = c.createLinearGradient(0, top - 12, 0, top + 7);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(1, '#d3e1ea');
      c.fillStyle = g;
      c.fill();
    }
    for (const s of D.glit) {
      const k = Math.pow(Math.max(0, Math.sin(time * s.sp + s.ph)), 8);
      if (k > 0.05) star4(s.x, s.y, s.s * (0.45 + 0.8 * k), k);
    }
  }
  function drawVeil(a: number) {
    const { x, y, w, h } = D.rect, c = dctx, edge = 56, top = D.state === 'brush' ? D.sweep : y - edge;
    if (top - edge > y + h) return;
    c.save();
    c.beginPath();
    if (typeof c.roundRect === 'function') c.roundRect(x, y, w, h, 16);
    else c.rect(x, y, w, h);
    c.clip();
    c.globalAlpha = a;
    const g = c.createLinearGradient(0, top - edge, 0, top);
    g.addColorStop(0, 'rgba(236,243,247,0)');
    g.addColorStop(1, 'rgba(238,244,248,.97)');
    c.fillStyle = g;
    c.fillRect(x, top - edge, w, edge);
    const g2 = c.createLinearGradient(0, y, 0, y + h);
    g2.addColorStop(0, 'rgba(246,249,252,.98)');
    g2.addColorStop(1, 'rgba(224,234,241,.96)');
    c.fillStyle = g2;
    c.fillRect(x, Math.max(top, y), w, y + h - Math.max(top, y));
    c.restore();
  }
  const toFall = (x: number, y: number, r: number, a: number, small: boolean) =>
    D.fall.push({ x, y, r, a, vx: rnd(-30, 70), vy: rnd(-50, 30), tw: Math.random() < (small ? 0.1 : 0.16), ph: rnd(0, 6.3), gy: D.dh - rnd(2, 36), land: 0 });
  function renderDust(now: number) {
    const dt = Math.min(0.05, (now - (D.last || now)) / 1000), time = now / 1000, c = dctx, { x, y, w, h } = D.rect, small = innerWidth < 600;
    D.last = now;
    c.setTransform(D.dpr, 0, 0, D.dpr, 0, 0);
    c.clearRect(0, 0, D.dw, D.dh);
    if (D.state === 'in') D.veil = Math.min(1, D.veil + dt * 3.4);
    if (D.state === 'brush') {
      const p = clamp01((now - D.t0) / D.dur), e = p < 0.5 ? 2 * p * p : 1 - Math.pow(2 - 2 * p, 2) / 2;
      D.sweep = y - 30 + (h + 90) * e;
      for (let i = D.cover.length - 1; i >= 0; i--) {
        const qf = D.cover[i];
        if (qf.y + qf.j < D.sweep) { D.cover.splice(i, 1); toFall(qf.x, qf.y, qf.r, qf.a, small); }
      }
      if (D.sweep > y && D.sweep < y + h) {
        const n = Math.round((w / (small ? 13 : 8)) * dt * 60);
        for (let i = 0; i < n; i++) toFall(x + 4 + Math.random() * (w - 8), D.sweep - rnd(0, 14), rnd(0.5, 1.5), rnd(0.5, 0.95), small);
      }
      if (!D.shone && D.sweep > y + h * 0.3) { D.shone = true; shine(); }
      if (p >= 1) { D.state = 'clear'; D.cover = []; }
    }
    if (D.state === 'cover' || D.state === 'in' || D.state === 'brush') {
      const a = D.state === 'in' ? D.veil : 1;
      drawVeil(a);
      for (const qf of D.cover) {
        const k = qf.tw ? 0.35 + 0.65 * Math.pow(Math.max(0, Math.sin(time * 3 + qf.ph)), 6) : 1;
        c.globalAlpha = qf.a * a * k;
        c.drawImage(FLAKE, qf.x - qf.r * 1.6, qf.y - qf.r * 1.6, qf.r * 3.2, qf.r * 3.2);
        if (qf.tw && k > 0.7) star4(qf.x, qf.y, qf.r * 2.4, a * (k - 0.5));
      }
    }
    for (let i = D.fall.length - 1; i >= 0; i--) {
      const f = D.fall[i];
      let al = f.a;
      if (!f.land) {
        f.vy = Math.min(160 + f.r * 110, f.vy + 760 * dt);
        f.vx *= 1 - 1.4 * dt;
        f.x += (f.vx + Math.sin(time * 2.4 + f.ph) * 14) * dt;
        f.y += f.vy * dt;
        if (f.y >= f.gy) { f.y = f.gy; f.land = time; }
      } else {
        al *= 1 - (time - f.land) / 0.9;
        if (al <= 0) { D.fall.splice(i, 1); continue; }
      }
      if (f.tw) {
        const k = Math.pow(Math.max(0, Math.sin(time * 7 + f.ph)), 4);
        al *= 0.45 + 0.55 * k;
        if (k > 0.6) star4(f.x, f.y, f.r * 2.6, al);
      }
      c.globalAlpha = al;
      c.drawImage(FLAKE, f.x - f.r * 1.6, f.y - f.r * 1.6, f.r * 3.2, f.r * 3.2);
    }
    drawCap(time);
    c.globalAlpha = 1;
  }
  function dustLoop(now: number) {
    D.raf = 0;
    if (!alive) return;
    renderDust(now);
    if (D.state !== 'idle') D.raf = requestAnimationFrame(dustLoop);
  }
  const runDust = () => { if (!D.raf) D.raf = requestAnimationFrame(dustLoop); };
  function coverDust() { D.state = 'cover'; D.veil = 1; D.fall = []; layoutDust(); runDust(); }
  function startBrush() {
    cancel(D.bt);
    if (D.state !== 'cover') return;
    D.state = 'brush';
    D.t0 = performance.now();
    D.dur = 900 + D.rect.h * 0.7;
    D.shone = false;
    /* chốt an toàn: hết giờ thì chắc chắn lời chúc đã lộ ra, dù vòng vẽ có bị dừng */
    cancel(D.timer);
    D.timer = later(clearDust, D.dur + 1500);
  }
  function clearDust() {
    cancel(D.timer);
    cancel(D.bt);
    if (D.state === 'idle') return;
    D.state = 'clear';
    D.cover = [];
    D.fall = [];
    if (!D.shone) { D.shone = true; shine(); }
    renderDust(performance.now());
  }
  function stopDust() {
    cancel(D.timer);
    cancel(D.bt);
    D.state = 'idle';
    D.cover = [];
    D.fall = [];
    if (D.raf) cancelAnimationFrame(D.raf);
    D.raf = 0;
    dctx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.clearRect(0, 0, dustCv.width, dustCv.height);
  }
  /* chạm vào thiệp đang phủ tuyết thì phủi ngay */
  onEl(gift, 'click', () => { if (D.state === 'cover' && !gift.classList.contains('wrapped')) startBrush(); });

  /* tia sáng bung ra từ một điểm (toạ độ trong .gift) */
  function sparkle(x: number, y: number, n: number, dist: number) {
    if (reduce) return;
    for (let i = 0; i < n; i++) {
      const s = document.createElement('span');
      s.className = 'spark';
      s.style.left = x + 'px';
      s.style.top = y + 'px';
      const a = (i / n) * Math.PI * 2 + (i % 3) * 0.35, d = dist * (0.55 + (0.45 * ((i * 37) % 10)) / 10), sz = 0.6 + ((i * 53) % 10) / 14;
      gift.appendChild(s);
      s.animate(
        [{ transform: 'translate(0,0) scale(.2)', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) scale(${sz}) rotate(90deg)`, opacity: 0 }],
        { duration: 700 + (i % 4) * 120, easing: 'cubic-bezier(.2,.7,.3,1)' },
      ).onfinish = () => s.remove();
    }
  }
  function shine() {
    gift.classList.remove('shine');
    void gift.offsetWidth;
    gift.classList.add('shine');
  }
  const removeSparks = () => gift.querySelectorAll('.spark').forEach((x) => x.remove());
  const topSpark = () => sparkle(gift.offsetWidth / 2, cssNum(gift, '--et'), 12, 70);
  /* Mở thiệp: cửa sổ hoa hồng hiện giữa màn hình, từng cánh kính sáng lên, hào quang toả, thiệp (phủ tuyết) hiện dần
     trong khi hoa hồng bay lên đậu trên mép; rồi tuyết được phủi xuống. Chốt an toàn: hết giờ thì luôn kết thúc. */
  let fxTimer = 0;
  function endFx() {
    cancel(fxTimer);
    if (!gift.classList.contains('wrapped')) return;
    gift.classList.remove('wrapped');
    stopFx();
    removeSparks();
    topSpark();
    cancel(D.bt);
    D.bt = later(startBrush, 450);
  }
  function openFx() {
    cancel(fxTimer);
    stopFx();
    removeSparks();
    if (reduce) {
      gift.classList.remove('wrapped');
      stopDust();
      D.state = 'clear';
      layoutDust();
      renderDust(performance.now());
      shine();
      return;
    }
    gift.classList.add('wrapped');
    coverDust();
    const T = FX_T, w = gift.offsetWidth, h = gift.offsetHeight, bs = cssNum(gift, '--bs') || 1;
    const dy = Math.round((h / 2 - cssNum(gift, '--et')) / bs);
    const ease = 'cubic-bezier(.65,0,.35,1)', at = (y: number, k: number) => `translateY(${y}px) scale(${k})`;
    gift.querySelectorAll('.pt').forEach((p, i) => {
      const o = 0.03 + i * 0.024;
      p.animate([{ opacity: 0.12 }, { opacity: 0.12, offset: o }, { opacity: 1, offset: o + 0.07 }, { opacity: 1 }], { duration: T });
    });
    gift.querySelector('.rays')?.animate(
      [
        { opacity: 0, transform: 'scale(.5) rotate(0deg)' },
        { opacity: 0, transform: 'scale(.5) rotate(0deg)', offset: 0.3 },
        { opacity: 0.95, transform: 'scale(1.1) rotate(20deg)', offset: 0.44 },
        { opacity: 0, transform: 'scale(1.45) rotate(40deg)', offset: 0.72 },
        { opacity: 0, transform: 'scale(1.45) rotate(40deg)' },
      ],
      { duration: T },
    );
    const fade: Keyframe[] = [{ opacity: 0 }, { opacity: 0, offset: 0.45, easing: 'ease-out' }, { opacity: 1 }];
    [card, art, dustCv, ...gift.querySelectorAll('.glint')].forEach((el) => el.animate(fade, { duration: T }));
    later(() => sparkle(w / 2, h / 2, 20, 120), T * 0.44);
    embEl.animate(
      [{ transform: at(dy, 1.7) }, { transform: at(dy, 1.7), offset: 0.38 }, { transform: at(dy, 1.9), offset: 0.44 }, { transform: at(dy, 1.7), offset: 0.5, easing: ease }, { transform: at(0, 1) }],
      { duration: T },
    ).onfinish = endFx;
    fxTimer = later(endFx, T + 250);
  }
  /* Lời chúc + Lời Chúa nằm khít trong thẻ, không cuộn. Ưu tiên giữ chữ to: nới rộng thẻ (máy tính) -> co chữ từng nấc
     -> màn thấp: ẩn đoạn giới thiệu, thu nhỏ tiêu đề rồi co tiếp -> màn rất thấp: thẻ sát mép, lề nhỏ. Chữ tối thiểu 14px. */
  function fit() {
    const c = card, maxW = innerWidth - 32, widths = [460, 530, 600].filter((w) => w <= maxW);
    if (!widths.length) widths.push(maxW);
    const steps: Array<readonly [number, number, number]> = [
      ...FIT.slice(0, 5).map((x) => [0, ...x] as const),
      ...FIT.map((x) => [1, ...x] as const),
      ...FIT.slice(3).map((x) => [2, ...x] as const),
    ];
    let ok = false;
    out: for (const [lv, f, l] of steps) {
      c.classList.toggle('compact', lv >= 1);
      c.classList.toggle('tight', lv >= 2);
      c.style.setProperty('--fs', f + 'px');
      c.style.setProperty('--lh', String(l));
      for (const w of widths) {
        gift.style.setProperty('--cw', w + 'px');
        if (c.scrollHeight <= c.clientHeight + 1) { ok = true; break out; }
      }
    }
    c.classList.toggle('scrolls', !ok);
    decorate();
    layoutDust();
    return ok;
  }
  function fill() {
    const w = bag(wi, opts.wishes.length), v = bag(vi, opts.verses.length);
    wishEl.textContent = opts.wishes[w] ?? '';
    const verse = opts.verses[v];
    verseEl.textContent = verse ? `“${verse.text}”` : '';
    refEl.textContent = verse ? `(${verse.ref})` : '';
    fit();
  }
  function surprise() {
    if (cardOpen) return;
    cardOpen = true;
    bubbleShown = false;
    bubble.classList.remove('show');
    spawnBurst(W < 600 ? 220 : 340);
    fill();
    later(() => {
      modal.classList.add('open');
      fit();
      openFx();
      moreBtn.focus({ preventScroll: true });
    }, reduce ? 0 : 1100);
  }
  onEl(hit, 'click', surprise);
  onEl(bubble, 'click', surprise);
  /* đổi lời chúc: tuyết phủ nhanh lên thiệp, đổi chữ bên dưới, rồi phủi xuống */
  onEl(moreBtn, 'click', () => {
    if (reduce) { fill(); return; }
    spawnBurst(120);
    cancel(D.timer);
    cancel(D.bt);
    D.state = 'in';
    D.veil = 0;
    layoutDust();
    runDust();
    D.bt = later(() => {
      fill();
      D.state = 'cover';
      D.veil = 1;
      layoutDust();
      D.bt = later(startBrush, 280);
    }, 320);
  });
  function closeCard() {
    modal.classList.remove('open');
    cancel(fxTimer);
    stopFx();
    stopDust();
    gift.classList.remove('wrapped', 'shine');
    removeSparks();
    later(() => { cardOpen = false; }, 500);
    hit.focus({ preventScroll: true });
  }
  onEl(closeBtn, 'click', closeCard);
  onEl(modal, 'click', (e) => { if (e.target === modal) closeCard(); });
  on(window, 'keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (cardOpen) closeCard();
    else opts.onDismiss();
  });
  let rz = 0;
  on(window, 'resize', () => {
    cancel(rz);
    rz = later(() => { build(); fit(); }, 150);
  });

  build();
  frameId = requestAnimationFrame(frame);
  if (document.fonts) void document.fonts.ready.then(() => { if (alive && cardOpen) fit(); });

  return () => {
    alive = false;
    cancelAnimationFrame(frameId);
    if (D.raf) cancelAnimationFrame(D.raf);
    for (const id of timers) clearTimeout(id);
    timers.clear();
    for (const off of listeners) off();
    stopFx();
    removeSparks();
  };
}
