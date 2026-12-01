import { ALIGN_MARK, classifyLine, splitAlign, type Align } from './rich-text';

/**
 * Thao tác của thanh công cụ định dạng (ô nhập "Ý nghĩa tác phẩm") dưới dạng hàm thuần để kiểm thử được.
 * Mỗi hàm trả về một thay đổi: thay đoạn [start, end) bằng `text`, rồi chọn [selStart, selEnd) — tính theo chuỗi MỚI.
 */
export interface Edit {
  start: number;
  end: number;
  text: string;
  selStart: number;
  selEnd: number;
}

export type Marker = '**' | '*' | '==';
export type ListKind = 'dot' | 'dash' | 'num';

const LIST_PREFIX = /^(\s*(?:[•*]|[-–]|\d{1,3}[.)])\s+)/;

/** Số dấu "*" liền nhau ngay trước vị trí `at` (đi về bên trái). */
function starsBefore(v: string, at: number): number {
  let n = 0;
  while (at - n - 1 >= 0 && v[at - n - 1] === '*') n++;
  return n;
}
/** Số dấu "*" liền nhau bắt đầu từ vị trí `at` (đi về bên phải). */
function starsFrom(v: string, at: number): number {
  let n = 0;
  while (v[at + n] === '*') n++;
  return n;
}

/**
 * Chữ [s, e) đang có định dạng `m` ở NGAY bên ngoài? Trả về số ký tự cần gỡ mỗi bên (0 = không có).
 * Dấu "*" tính theo số sao liền nhau: 1 = nghiêng, 2 = đậm, 3 = đậm + nghiêng.
 */
function markerOutside(v: string, s: number, e: number, m: Marker): number {
  if (m === '==') return v.slice(s - 2, s) === '==' && v.slice(e, e + 2) === '==' ? 2 : 0;
  const l = starsBefore(v, s);
  const r = starsFrom(v, e);
  if (m === '**') return l >= 2 && r >= 2 ? 2 : 0;
  return l % 2 === 1 && r % 2 === 1 ? 1 : 0;
}

/** Đoạn `t` tự bọc trong `m` (ký hiệu nằm trong vùng chọn)? Trả về chuỗi đã gỡ, hoặc null. */
function unwrapInside(t: string, m: Marker): string | null {
  if (m === '==') return t.length > 4 && t.startsWith('==') && t.endsWith('==') ? t.slice(2, -2) : null;
  const l = starsFrom(t, 0);
  const r = starsBefore(t, t.length);
  if (l + r >= t.length) return null; // toàn dấu sao
  if (m === '**') return l >= 2 && r >= 2 ? t.slice(2, t.length - 2) : null; // gỡ cặp ngoài cùng
  // nghiêng ở trong cùng (sát chữ): gỡ dấu sao sát chữ
  return l % 2 === 1 && r % 2 === 1 ? t.slice(0, l - 1) + t.slice(l, t.length - r) + t.slice(t.length - r + 1) : null;
}

/** Tách một dòng: dấu đầu dòng (chỉ khi dòng bắt đầu tại đầu dòng thật) / khoảng trắng đầu, phần chữ, khoảng trắng cuối. */
function splitLine(line: string, atLineStart: boolean) {
  // Đầu dòng thật: ký hiệu căn lề ("[giữa] ") và dấu đầu dòng luôn nằm NGOÀI ký hiệu đậm / nghiêng
  const alignLen = atLineStart ? splitAlign(line).length : 0;
  const afterAlign = line.slice(alignLen);
  const prefix = line.slice(0, alignLen) + ((atLineStart ? LIST_PREFIX.exec(afterAlign)?.[1] : undefined) ?? /^\s*/.exec(afterAlign)![0]);
  const rest = line.slice(prefix.length);
  const trail = /\s*$/.exec(rest)![0];
  return { prefix, core: rest.slice(0, rest.length - trail.length), trail };
}

/** Nút Đậm / Nghiêng / Tô vàng (và Ctrl+B / Ctrl+I): bọc chữ đang chọn, bấm lại thì gỡ. */
export function toggleWrap(v: string, s: number, e: number, m: Marker, placeholder: string): Edit {
  const insertPlaceholder = (at: number, before = '', after = ''): Edit => {
    const text = `${before}${m}${placeholder}${m}${after}`;
    const selStart = at + before.length + m.length;
    return { start: at, end: at + (e - s), text, selStart, selEnd: selStart + placeholder.length };
  };
  if (s === e) return { ...insertPlaceholder(s), end: s };

  const around = markerOutside(v, s, e, m);
  if (around) return { start: s - around, end: e + around, text: v.slice(s, e), selStart: s - around, selEnd: e - around };

  const sel = v.slice(s, e);
  const atLineStart = s === 0 || v[s - 1] === '\n';

  if (!sel.includes('\n')) {
    const inner = unwrapInside(sel, m);
    if (inner !== null) return { start: s, end: e, text: inner, selStart: s, selEnd: s + inner.length };
    const { prefix, core, trail } = splitLine(sel, atLineStart);
    if (!core) {
      // Chỉ chọn dấu đầu dòng → chèn chữ mẫu sau dấu; chỉ chọn khoảng trắng → giữ 1 khoảng trắng mỗi bên
      const isList = atLineStart && LIST_PREFIX.test(sel);
      return insertPlaceholder(s, isList ? prefix : ' ', isList ? '' : ' ');
    }
    const selStart = s + prefix.length + m.length;
    return { start: s, end: e, text: `${prefix}${m}${core}${m}${trail}`, selStart, selEnd: selStart + core.length };
  }

  // Nhiều dòng: ký hiệu không nối qua xuống dòng → xử lý từng dòng, giữ dấu đầu dòng, bỏ qua dòng trống.
  const parts = sel.split('\n').map((line, i) => ({ line, ...splitLine(line, i > 0 || atLineStart) }));
  const filled = parts.filter((p) => p.core);
  const allWrapped = filled.length > 0 && filled.every((p) => unwrapInside(p.core, m) !== null);
  const text = parts
    .map((p) => {
      if (!p.core) return p.line;
      if (allWrapped) return p.prefix + unwrapInside(p.core, m)! + p.trail;
      if (unwrapInside(p.core, m) !== null) return p.line; // dòng đã có định dạng này: giữ nguyên, không bọc chồng
      return `${p.prefix}${m}${p.core}${m}${p.trail}`;
    })
    .join('\n');
  return { start: s, end: e, text, selStart: s, selEnd: s + text.length };
}

const prefixFor = (kind: ListKind, n: number) => (kind === 'dot' ? '• ' : kind === 'dash' ? '- ' : `${n}. `);

/** Các dòng chứa vùng chọn (hoặc dòng có con trỏ): [start, end) tính theo đầu / cuối dòng. */
function lineRange(v: string, s: number, e0: number) {
  let e = e0;
  if (e > s && v[e - 1] === '\n') e -= 1; // chọn tới đầu dòng sau thì không tính dòng đó
  const start = v.lastIndexOf('\n', s - 1) + 1;
  const nl = v.indexOf('\n', e);
  const end = nl === -1 ? v.length : nl;
  return { start, end, lines: v.slice(start, end).split('\n') };
}

/** Bỏ ký hiệu căn lề ở đầu dòng (nếu có). */
const withoutAlign = (l: string) => l.slice(splitAlign(l).length);

/** Nút danh sách: biến các dòng đang chọn (hoặc dòng có con trỏ) thành danh sách; đã đúng loại thì bỏ. */
export function toggleList(v: string, s: number, e0: number, kind: ListKind): Edit {
  const { start, end, lines } = lineRange(v, s, e0);
  const filled = lines.filter((l) => l.trim());
  const allHave = filled.length > 0 && filled.every((l) => classifyLine(withoutAlign(l)).kind === kind);
  let n = 0;
  const text = lines
    .map((l) => {
      if (!l.trim() && lines.length > 1) return l;
      // Danh sách luôn căn trái → bỏ ký hiệu căn lề khi biến dòng thành mục danh sách
      const body = withoutAlign(l).replace(LIST_PREFIX, '');
      if (allHave) return body;
      n += 1;
      return prefixFor(kind, n) + body;
    })
    .join('\n');
  return { start, end, text, selStart: start + text.length, selEnd: start + text.length };
}

/**
 * Nút Căn trái / giữa / phải: căn các dòng đang chọn (hoặc dòng có con trỏ) bằng ký hiệu đầu dòng.
 * Căn trái = bỏ ký hiệu. Bấm lại đúng kiểu mà TẤT CẢ dòng đã có → về căn trái. Dòng trống và dòng danh sách
 * (luôn căn trái) giữ nguyên.
 */
export function setAlign(v: string, s: number, e0: number, align: Align): Edit {
  const { start, end, lines } = lineRange(v, s, e0);
  const target = (l: string) => l.trim() !== '' && withoutAlign(l).trim() !== '' && classifyLine(withoutAlign(l)).kind === 'p';
  const eligible = lines.filter(target);
  const allAlready = align !== 'left' && eligible.length > 0 && eligible.every((l) => splitAlign(l).align === align);
  const next: Align = allAlready ? 'left' : align;
  const text = lines
    .map((l) => {
      if (!target(l)) return l;
      const body = withoutAlign(l).replace(/^[ \t]+/, '');
      return next === 'left' ? body : `${ALIGN_MARK[next]} ${body}`;
    })
    .join('\n');
  return { start, end, text, selStart: start + text.length, selEnd: start + text.length };
}

/**
 * Enter trong dòng danh sách: thêm dòng mới có dấu đầu dòng (số tự tăng); dòng danh sách trống thì thoát danh sách.
 * Trả về null khi để trình duyệt xử lý Enter bình thường (dòng thường, đang chọn chữ, con trỏ trong dấu đầu dòng).
 */
export function listEnter(v: string, s: number, e: number): Edit | null {
  if (s !== e) return null;
  const lineStart = v.lastIndexOf('\n', s - 1) + 1;
  const nl = v.indexOf('\n', s);
  const lineEnd = nl === -1 ? v.length : nl;
  const full = v.slice(lineStart, lineEnd);
  const line = classifyLine(full);
  if (line.kind === 'p') return null;
  if (s - lineStart < (LIST_PREFIX.exec(full)?.[1] ?? '').length) return null;
  if (!line.text.trim()) return { start: lineStart, end: lineEnd, text: '', selStart: lineStart, selEnd: lineStart };
  const insert = `\n${line.kind === 'num' ? `${line.n + 1}. ` : line.kind === 'dot' ? '• ' : '- '}`;
  return { start: s, end: s, text: insert, selStart: s + insert.length, selEnd: s + insert.length };
}
