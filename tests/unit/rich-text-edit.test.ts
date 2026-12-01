import { describe, expect, it } from 'vitest';
import { listEnter, setAlign, toggleList, toggleWrap, type Edit } from '@/lib/rich-text-edit';

/** Áp một thay đổi vào chuỗi; trả về chuỗi mới + đoạn đang được chọn sau khi sửa. */
const apply = (v: string, e: Edit | null) => {
  if (!e) return { value: v, selected: null as string | null };
  const value = v.slice(0, e.start) + e.text + v.slice(e.end);
  return { value, selected: value.slice(e.selStart, e.selEnd) };
};
/** Chọn đoạn `part` (lần xuất hiện đầu tiên) trong `v`. */
const sel = (v: string, part: string) => {
  const s = v.indexOf(part);
  if (s < 0) throw new Error(`không thấy "${part}"`);
  return [s, s + part.length] as const;
};

describe('toggleWrap — in đậm / nghiêng / tô vàng', () => {
  it('bọc chữ đang chọn và giữ vùng chọn quanh chữ', () => {
    const v = 'Hang đá khiêm nhường';
    expect(apply(v, toggleWrap(v, ...sel(v, 'khiêm nhường'), '**', 'x'))).toEqual({ value: 'Hang đá **khiêm nhường**', selected: 'khiêm nhường' });
    expect(apply(v, toggleWrap(v, ...sel(v, 'khiêm'), '*', 'x')).value).toBe('Hang đá *khiêm* nhường');
    expect(apply(v, toggleWrap(v, ...sel(v, 'Hang đá'), '==', 'x')).value).toBe('==Hang đá== khiêm nhường');
  });
  it('không chọn gì → chèn chữ mẫu và chọn sẵn để gõ đè', () => {
    expect(apply('Ab ', toggleWrap('Ab ', 3, 3, '**', 'chữ đậm'))).toEqual({ value: 'Ab **chữ đậm**', selected: 'chữ đậm' });
  });
  it('khoảng trắng ở hai đầu vùng chọn được đẩy ra ngoài ký hiệu', () => {
    const v = 'Ánh sáng vàng';
    expect(apply(v, toggleWrap(v, 0, 9, '**', 'x')).value).toBe('**Ánh sáng** vàng');
    expect(apply(v, toggleWrap(v, 3, 9, '*', 'x')).value).toBe('Ánh *sáng* vàng');
  });
  it('bấm lại khi chữ đã có định dạng (chọn phần chữ bên trong) → bỏ định dạng', () => {
    for (const m of ['**', '*', '=='] as const) {
      const v = `a ${m}chữ${m} b`;
      expect(apply(v, toggleWrap(v, ...sel(v, 'chữ'), m, 'x'))).toEqual({ value: 'a chữ b', selected: 'chữ' });
    }
  });
  it('bấm lại khi vùng chọn gồm cả ký hiệu → bỏ định dạng', () => {
    for (const m of ['**', '*', '=='] as const) {
      const v = `a ${m}chữ${m} b`;
      expect(apply(v, toggleWrap(v, ...sel(v, `${m}chữ${m}`), m, 'x')).value).toBe('a chữ b');
    }
  });
  it('LỖI CŨ: chữ đang đậm, bấm Nghiêng → thành đậm + nghiêng (không biến đậm thành nghiêng)', () => {
    const v = 'a **chữ** b';
    expect(apply(v, toggleWrap(v, ...sel(v, 'chữ'), '*', 'x')).value).toBe('a ***chữ*** b');
    expect(apply(v, toggleWrap(v, ...sel(v, '**chữ**'), '*', 'x')).value).toBe('a ***chữ*** b');
  });
  it('chữ đang nghiêng, bấm Đậm → đậm + nghiêng', () => {
    const v = 'a *chữ* b';
    expect(apply(v, toggleWrap(v, ...sel(v, 'chữ'), '**', 'x')).value).toBe('a ***chữ*** b');
  });
  it('đậm + nghiêng: bỏ từng loại riêng, không mất loại còn lại', () => {
    const v = 'a ***chữ*** b';
    expect(apply(v, toggleWrap(v, ...sel(v, 'chữ'), '*', 'x')).value).toBe('a **chữ** b');
    expect(apply(v, toggleWrap(v, ...sel(v, 'chữ'), '**', 'x')).value).toBe('a *chữ* b');
    expect(apply(v, toggleWrap(v, ...sel(v, '***chữ***'), '**', 'x')).value).toBe('a *chữ* b');
    expect(apply(v, toggleWrap(v, ...sel(v, '***chữ***'), '*', 'x')).value).toBe('a **chữ** b');
  });
  it('LỖI CŨ: chọn cả dòng danh sách rồi in đậm → giữ dấu đầu dòng bên ngoài', () => {
    for (const line of ['• Giấy kraft', '- Giấy kraft', '1. Giấy kraft']) {
      const prefix = line.slice(0, line.indexOf('G'));
      expect(apply(line, toggleWrap(line, 0, line.length, '**', 'x'))).toEqual({ value: `${prefix}**Giấy kraft**`, selected: 'Giấy kraft' });
    }
  });
  it('giữa câu có dấu "-" thì không coi là dấu đầu dòng', () => {
    const v = 'Đêm - Thánh';
    expect(apply(v, toggleWrap(v, ...sel(v, '- Thánh'), '**', 'x')).value).toBe('Đêm **- Thánh**');
  });
  it('chọn nhiều dòng → bọc từng dòng, giữ dấu đầu dòng, bỏ qua dòng trống', () => {
    const v = '• Giấy\n\n• Đá tự nhiên\nĐoạn văn';
    expect(apply(v, toggleWrap(v, 0, v.length, '**', 'x')).value).toBe('• **Giấy**\n\n• **Đá tự nhiên**\n**Đoạn văn**');
  });
  it('LỖI CŨ: chọn nhiều dòng đã đậm, bấm Đậm lần nữa → bỏ đậm từng dòng', () => {
    const v = '• **Giấy**\n**Đoạn văn**';
    expect(apply(v, toggleWrap(v, 0, v.length, '**', 'x')).value).toBe('• Giấy\nĐoạn văn');
  });
  it('chọn nhiều dòng mà chỉ một số dòng đã đậm → đậm hết (không bọc chồng dòng đã đậm)', () => {
    const v = '**Một**\nHai';
    expect(apply(v, toggleWrap(v, 0, v.length, '**', 'x')).value).toBe('**Một**\n**Hai**');
  });
  it('vùng chọn chỉ toàn khoảng trắng → chèn chữ mẫu', () => {
    const v = 'a   b';
    expect(apply(v, toggleWrap(v, 1, 4, '==', 'mẫu')).value).toBe('a ==mẫu== b');
  });
});

describe('toggleList — chấm tròn / gạch đầu dòng / đánh số', () => {
  it('chọn nhiều dòng → thành danh sách; bấm lại → bỏ danh sách', () => {
    const v = 'Giấy\nĐá';
    const dot = apply(v, toggleList(v, 0, v.length, 'dot')).value;
    expect(dot).toBe('• Giấy\n• Đá');
    expect(apply(dot, toggleList(dot, 0, dot.length, 'dot')).value).toBe('Giấy\nĐá');
  });
  it('đổi loại danh sách; đánh số lại từ 1', () => {
    const v = '• Giấy\n• Đá';
    expect(apply(v, toggleList(v, 0, v.length, 'num')).value).toBe('1. Giấy\n2. Đá');
    expect(apply(v, toggleList(v, 0, v.length, 'dash')).value).toBe('- Giấy\n- Đá');
  });
  it('con trỏ ở dòng giữa (không chọn) → chỉ đổi dòng đó', () => {
    const v = 'A\nB\nC';
    expect(apply(v, toggleList(v, 2, 2, 'dot')).value).toBe('A\n• B\nC');
  });
  it('ô trống → chèn dấu đầu dòng', () => {
    expect(apply('', toggleList('', 0, 0, 'num')).value).toBe('1. ');
  });
  it('dòng có định dạng vẫn giữ nguyên chữ', () => {
    const v = '**Giấy** kraft';
    expect(apply(v, toggleList(v, 0, 0, 'dash')).value).toBe('- **Giấy** kraft');
  });
});

describe('setAlign — căn trái / giữa / phải theo dòng', () => {
  it('con trỏ trong 1 dòng → chỉ dòng đó được căn, dòng khác giữ nguyên', () => {
    const v = 'Dòng 1\nDòng 2\nDòng 3';
    expect(apply(v, setAlign(v, 9, 9, 'center')).value).toBe('Dòng 1\n[giữa] Dòng 2\nDòng 3');
    expect(apply(v, setAlign(v, 0, 0, 'right')).value).toBe('[phải] Dòng 1\nDòng 2\nDòng 3');
  });
  it('bôi đen nhiều dòng → căn tất cả các dòng đó, bỏ qua dòng trống', () => {
    const v = 'A\n\nB\nC';
    expect(apply(v, setAlign(v, 0, v.length, 'center')).value).toBe('[giữa] A\n\n[giữa] B\n[giữa] C');
  });
  it('đổi từ giữa sang phải (thay ký hiệu, không chồng 2 ký hiệu)', () => {
    const v = '[giữa] A';
    expect(apply(v, setAlign(v, 8, 8, 'right')).value).toBe('[phải] A');
  });
  it('bấm lại nút đang chọn → về căn trái; nút Căn trái → bỏ ký hiệu', () => {
    expect(apply('[giữa] A', setAlign('[giữa] A', 8, 8, 'center')).value).toBe('A');
    expect(apply('[phải] A', setAlign('[phải] A', 0, 0, 'left')).value).toBe('A');
    expect(apply('A', setAlign('A', 0, 0, 'left')).value).toBe('A');
  });
  it('nhiều dòng lẫn lộn → căn hết theo nút bấm (chỉ gỡ khi TẤT CẢ đã đúng loại đó)', () => {
    const v = '[giữa] A\nB';
    expect(apply(v, setAlign(v, 0, v.length, 'center')).value).toBe('[giữa] A\n[giữa] B');
    const w = '[giữa] A\n[giữa] B';
    expect(apply(w, setAlign(w, 0, w.length, 'center')).value).toBe('A\nB');
  });
  it('dòng danh sách không đổi (danh sách luôn căn trái)', () => {
    const v = '• Giấy\nĐoạn văn';
    expect(apply(v, setAlign(v, 0, v.length, 'center')).value).toBe('• Giấy\n[giữa] Đoạn văn');
  });
  it('giữ nguyên định dạng trong dòng', () => {
    const v = '**Đêm** *Thánh*';
    expect(apply(v, setAlign(v, 3, 3, 'center')).value).toBe('[giữa] **Đêm** *Thánh*');
  });
});

describe('căn lề kết hợp với các nút khác', () => {
  it('in đậm cả dòng đã căn giữa → ký hiệu căn lề ở ngoài', () => {
    const v = '[giữa] Đêm Thánh';
    expect(apply(v, toggleWrap(v, 0, v.length, '**', 'x'))).toEqual({ value: '[giữa] **Đêm Thánh**', selected: 'Đêm Thánh' });
  });
  it('chọn nhiều dòng có căn lề rồi in đậm / bỏ đậm', () => {
    const v = '[giữa] A\n[phải] B';
    const bold = apply(v, toggleWrap(v, 0, v.length, '**', 'x')).value;
    expect(bold).toBe('[giữa] **A**\n[phải] **B**');
    expect(apply(bold, toggleWrap(bold, 0, bold.length, '**', 'x')).value).toBe('[giữa] A\n[phải] B');
  });
  it('biến dòng căn giữa thành danh sách → bỏ ký hiệu căn lề (danh sách căn trái)', () => {
    const v = '[giữa] Giấy\n[phải] Đá';
    expect(apply(v, toggleList(v, 0, v.length, 'dot')).value).toBe('• Giấy\n• Đá');
  });
  it('Enter ở dòng căn giữa → Enter bình thường (dòng mới căn trái)', () => {
    expect(listEnter('[giữa] Đêm', 10, 10)).toBeNull();
  });
});

describe('listEnter — Enter trong danh sách', () => {
  it('cuối dòng danh sách → dòng mới có dấu đầu dòng, số tự tăng', () => {
    expect(apply('1. Bước một', listEnter('1. Bước một', 11, 11)).value).toBe('1. Bước một\n2. ');
    expect(apply('• Giấy', listEnter('• Giấy', 6, 6)).value).toBe('• Giấy\n• ');
    expect(apply('- Ý', listEnter('- Ý', 3, 3)).value).toBe('- Ý\n- ');
  });
  it('dòng danh sách trống → thoát danh sách', () => {
    const v = '1. Một\n2. ';
    expect(apply(v, listEnter(v, v.length, v.length)).value).toBe('1. Một\n');
  });
  it('dòng thường / đang chọn chữ / con trỏ nằm trong dấu đầu dòng → Enter bình thường (null)', () => {
    expect(listEnter('Đoạn văn', 8, 8)).toBeNull();
    expect(listEnter('• Giấy', 2, 6)).toBeNull();
    expect(listEnter('• Giấy', 1, 1)).toBeNull();
  });
  it('con trỏ giữa dòng danh sách → tách dòng, phần sau sang mục mới', () => {
    expect(apply('• Giấy kraft', listEnter('• Giấy kraft', 6, 6)).value).toBe('• Giấy\n•  kraft');
  });
});
