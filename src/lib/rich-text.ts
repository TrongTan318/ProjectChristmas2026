import { normalizeNewlines } from './format';

/**
 * Định dạng đơn giản cho "Ý nghĩa tác phẩm" — lưu bằng KÝ HIỆU trong văn bản thường, KHÔNG lưu / hiển thị HTML:
 *   **đậm**   *nghiêng*   ==tô vàng nhấn mạnh==
 *   dòng "• …" (hoặc "* …") = chấm tròn · "- …" (hoặc "– …") = gạch đầu dòng · "1. …" = đánh số
 *   đầu dòng "[giữa] " / "[phải] " = căn giữa / căn phải dòng đó (không ký hiệu = trái; "[trái] " cũng = trái)
 * Đoạn văn cách nhau bằng dòng trống; xuống dòng đơn giữ nguyên trong đoạn.
 * Ký hiệu không đóng / sai chỗ → hiện nguyên chữ (không bao giờ làm vỡ trang).
 */

export type InlineNode =
  | { type: 'text'; text: string }
  | { type: 'bold' | 'italic' | 'mark'; children: InlineNode[] };

export type Align = 'left' | 'center' | 'right';

export const ALIGN_MARK: Record<Exclude<Align, 'left'>, string> = { center: '[giữa]', right: '[phải]' };
const ALIGN_NAMES: Record<string, Align> = { 'giữa': 'center', 'phải': 'right', 'trái': 'left' };

/**
 * Ký hiệu căn lề ở đầu dòng: trả về kiểu căn + độ dài phần ký hiệu (kể cả khoảng trắng sau) để cắt khỏi dòng.
 * So tên ở dạng NFC nên chữ dấu tách rời (NFD) vẫn nhận. Không phải ký hiệu hợp lệ → { align: 'left', length: 0 }.
 */
export function splitAlign(line: string): { align: Align; length: number } {
  const m = /^\s*\[([^\]\n]{2,12})\][ \t]*/.exec(line);
  const align = m ? ALIGN_NAMES[m[1]!.normalize('NFC').toLowerCase()] : undefined;
  return align ? { align, length: m![0].length } : { align: 'left', length: 0 };
}

export type RichBlock =
  | { type: 'paragraph'; lines: InlineNode[][]; align: Align[] }
  | { type: 'list'; style: 'dot' | 'dash'; items: InlineNode[][] }
  | { type: 'ordered'; start: number; items: InlineNode[][] };

/** Chữ / số / dấu tổ hợp (tiếng Việt dạng NFD tách dấu khỏi chữ cái). */
const WORD = /[\p{L}\p{N}\p{M}]/u;
const SPACE = /\s/;

const DOT_ITEM = /^\s*[•*]\s+(.*)$/;
const DASH_ITEM = /^\s*[-–]\s+(.*)$/;
const NUM_ITEM = /^\s*(\d{1,3})[.)]\s+(.*)$/;

type LineKind = { kind: 'p'; text: string } | { kind: 'dot' | 'dash'; text: string } | { kind: 'num'; n: number; text: string };

export function classifyLine(line: string): LineKind {
  const num = NUM_ITEM.exec(line);
  if (num) return { kind: 'num', n: Number(num[1]), text: num[2] ?? '' };
  const dot = DOT_ITEM.exec(line);
  if (dot) return { kind: 'dot', text: dot[1] ?? '' };
  const dash = DASH_ITEM.exec(line);
  if (dash) return { kind: 'dash', text: dash[1] ?? '' };
  return { kind: 'p', text: line };
}

const MARKERS = [
  { open: '**', type: 'bold' as const },
  { open: '==', type: 'mark' as const },
  { open: '*', type: 'italic' as const },
];

/** Vị trí ký hiệu đóng hợp lệ cho ký hiệu mở tại `i`, hoặc -1. */
function findClose(s: string, i: number, marker: string): number {
  const len = marker.length;
  const first = s[i + len];
  if (first === undefined || SPACE.test(first)) return -1; // "** chữ" không phải ký hiệu
  if (marker === '*') {
    // "*" giữa chữ (vd. 5*3) hoặc sát dấu "*" khác (đậm không đóng) không phải nghiêng
    if (first === '*' || (i > 0 && (WORD.test(s[i - 1]!) || s[i - 1] === '*'))) return -1;
    for (let j = i + 1; j < s.length; j++) {
      if (s[j] !== '*') continue;
      if (s[j + 1] === '*') {
        j++; // bỏ qua "**" (đậm lồng bên trong)
        continue;
      }
      const before = s[j - 1]!;
      const after = s[j + 1];
      if (!SPACE.test(before) && (after === undefined || !WORD.test(after))) return j;
    }
    return -1;
  }
  let j = s.indexOf(marker, i + len);
  while (j !== -1) {
    if (!SPACE.test(s[j - 1]!) && j > i + len) {
      // "***chữ***" (đậm + nghiêng): lấy "**" ngoài cùng làm dấu đóng để "*chữ*" bên trong thành nghiêng
      if (marker === '**' && s[j + 2] === '*' && s[i + 2] === '*') return j + 1;
      return j;
    }
    j = s.indexOf(marker, j + 1);
  }
  return -1;
}

export function parseInline(s: string): InlineNode[] {
  const out: InlineNode[] = [];
  let buf = '';
  let i = 0;
  const flush = () => {
    if (buf) out.push({ type: 'text', text: buf });
    buf = '';
  };
  while (i < s.length) {
    let matched = false;
    for (const m of MARKERS) {
      if (!s.startsWith(m.open, i)) continue;
      const close = findClose(s, i, m.open);
      if (close === -1) continue;
      flush();
      out.push({ type: m.type, children: parseInline(s.slice(i + m.open.length, close)) });
      i = close + m.open.length;
      matched = true;
      break;
    }
    if (!matched) {
      buf += s[i];
      i++;
    }
  }
  flush();
  return out;
}

/** Tách văn bản thành các khối: đoạn văn / danh sách chấm tròn / gạch đầu dòng / đánh số. */
export function parseRichText(text: string): RichBlock[] {
  const blocks: RichBlock[] = [];
  const chunks = normalizeNewlines(text).split(/\n[ \t]*\n/);
  for (const chunk of chunks) {
    const lines = chunk.split('\n').filter((l, idx, arr) => !(l.trim() === '' && (idx === 0 || idx === arr.length - 1)));
    let current: RichBlock | null = null;
    for (const rawLine of lines) {
      // Ký hiệu căn lề đứng đầu dòng; dòng danh sách luôn căn trái nên ký hiệu chỉ có tác dụng với đoạn văn
      const { align, length } = splitAlign(rawLine);
      const raw = rawLine.slice(length);
      if (raw.trim() === '') continue;
      const line = classifyLine(raw);
      if (line.kind === 'p') {
        if (current?.type !== 'paragraph') blocks.push((current = { type: 'paragraph', lines: [], align: [] }));
        current.lines.push(parseInline(line.text.trim()));
        current.align.push(align);
      } else if (line.kind === 'num') {
        if (current?.type !== 'ordered') blocks.push((current = { type: 'ordered', start: line.n, items: [] }));
        current.items.push(parseInline(line.text.trim()));
      } else {
        const style = line.kind;
        if (current?.type !== 'list' || current.style !== style) blocks.push((current = { type: 'list', style, items: [] }));
        current.items.push(parseInline(line.text.trim()));
      }
    }
  }
  return blocks;
}
