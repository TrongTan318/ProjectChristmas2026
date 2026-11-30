import { describe, expect, it } from 'vitest';
import { parseInline, parseRichText, type InlineNode } from '@/lib/rich-text';

/** Viết gọn cây chữ để so sánh: đậm [b:..], nghiêng [i:..], tô vàng [m:..]. */
const show = (nodes: InlineNode[]): string =>
  nodes.map((n) => (n.type === 'text' ? n.text : `[${n.type[0]}:${show(n.children)}]`)).join('');

describe('parseInline', () => {
  it('đậm, nghiêng, tô vàng', () => {
    expect(show(parseInline('Hang đá **khiêm nhường** và *đơn sơ*, ==yêu thương== mọi người'))).toBe(
      'Hang đá [b:khiêm nhường] và [i:đơn sơ], [m:yêu thương] mọi người',
    );
  });
  it('lồng nhau: nghiêng trong đậm, đậm trong nghiêng, đậm trong tô vàng', () => {
    expect(show(parseInline('**rất *quan trọng* đấy**'))).toBe('[b:rất [i:quan trọng] đấy]');
    expect(show(parseInline('*câu **nhấn** này*'))).toBe('[i:câu [b:nhấn] này]');
    expect(show(parseInline('==Chúa **đến** rồi=='))).toBe('[m:Chúa [b:đến] rồi]');
  });
  it('ký hiệu thiếu dấu đóng → giữ nguyên chữ', () => {
    expect(show(parseInline('**chưa đóng và *cũng chưa'))).toBe('**chưa đóng và *cũng chưa');
    expect(show(parseInline('==dở dang'))).toBe('==dở dang');
  });
  it('dấu * trong phép tính / giữa chữ không bị hiểu là nghiêng', () => {
    expect(show(parseInline('Kích thước 2*3*4 mét'))).toBe('Kích thước 2*3*4 mét');
    expect(show(parseInline('a * b * c'))).toBe('a * b * c');
  });
  it('ký hiệu có khoảng trắng ngay sau dấu mở / trước dấu đóng → không định dạng', () => {
    expect(show(parseInline('** chữ** và ==chữ =='))).toBe('** chữ** và ==chữ ==');
  });
  it('ký hiệu rỗng → giữ nguyên', () => {
    expect(show(parseInline('**** và ===='))).toBe('**** và ====');
  });
  it('chữ có dấu tiếng Việt và dấu câu sát ký hiệu', () => {
    expect(show(parseInline('"**Đêm Thánh**", *ôi*!'))).toBe('"[b:Đêm Thánh]", [i:ôi]!');
  });
  it('LỖI CŨ: đậm + nghiêng ***chữ*** → đậm bọc nghiêng', () => {
    expect(show(parseInline('a ***chữ*** b'))).toBe('a [b:[i:chữ]] b');
    expect(show(parseInline('***Đêm Thánh Vô Cùng***'))).toBe('[b:[i:Đêm Thánh Vô Cùng]]');
  });
  it('nhiều đoạn đậm / nghiêng trên một dòng', () => {
    expect(show(parseInline('**a** và **b**, *c* và *d*'))).toBe('[b:a] và [b:b], [i:c] và [i:d]');
  });
  it('chữ tiếng Việt dạng tổ hợp (NFD, dấu tách rời) vẫn đúng', () => {
    const nfd = 'Thánh *ca* hay'.normalize('NFD');
    expect(show(parseInline(nfd))).toBe(`Th${'á'.normalize('NFD')}nh [i:ca] hay`);
    expect(show(parseInline('chữ*nghiêng*'.normalize('NFD')))).toBe('chữ*nghiêng*'.normalize('NFD'));
  });
  it('mã HTML chỉ là chữ thường (không bao giờ thành thẻ)', () => {
    expect(parseInline('<script>alert(1)</script>')).toEqual([{ type: 'text', text: '<script>alert(1)</script>' }]);
  });
});

describe('parseRichText', () => {
  it('văn bản cũ (không ký hiệu) → các đoạn văn như trước, giữ xuống dòng đơn', () => {
    const blocks = parseRichText('Đoạn 1 dòng a\nĐoạn 1 dòng b\n\nĐoạn 2');
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({ type: 'paragraph' });
    expect(blocks[0]!.type === 'paragraph' && blocks[0].lines.map(show)).toEqual(['Đoạn 1 dòng a', 'Đoạn 1 dòng b']);
  });
  it('chấm tròn, gạch đầu dòng, đánh số', () => {
    const blocks = parseRichText('• Giấy kraft\n• Thùng carton\n\n- Ý 1\n- Ý 2\n\n1. Bước một\n2. Bước hai');
    expect(blocks.map((b) => (b.type === 'paragraph' ? 'p' : b.type === 'list' ? b.style : `ol@${b.start}`))).toEqual(['dot', 'dash', 'ol@1']);
    expect(blocks[0]!.type === 'list' && blocks[0].items.map(show)).toEqual(['Giấy kraft', 'Thùng carton']);
  });
  it('dấu * và – ở đầu dòng cũng là danh sách; đánh số bắt đầu từ số khác 1', () => {
    const blocks = parseRichText('* một\n* hai\n\n– a\n\n3) ba\n4) bốn');
    expect(blocks.map((b) => (b.type === 'list' ? b.style : b.type === 'ordered' ? `ol@${b.start}` : 'p'))).toEqual(['dot', 'dash', 'ol@3']);
  });
  it('đoạn văn và danh sách liền nhau không cần dòng trống', () => {
    const blocks = parseRichText('Vật liệu gồm:\n• Giấy\n• Đá\nTất cả đều tái chế.');
    expect(blocks.map((b) => b.type)).toEqual(['paragraph', 'list', 'paragraph']);
  });
  it('định dạng trong mục danh sách (kể cả mục bắt đầu bằng chữ nghiêng / đậm)', () => {
    const blocks = parseRichText('• **Ánh sáng** vàng *ấm*\n* *nghiêng đầu mục*\n1. ***Bước*** một');
    expect(blocks[0]!.type === 'list' && blocks[0].items.map(show)).toEqual(['[b:Ánh sáng] vàng [i:ấm]', '[i:nghiêng đầu mục]']);
    expect(blocks[1]!.type === 'ordered' && show(blocks[1].items[0]!)).toBe('[b:[i:Bước]] một');
  });
  it('dòng bắt đầu bằng chữ đậm KHÔNG bị hiểu là danh sách', () => {
    expect(parseRichText('**Lưu ý:** dòng thường').map((b) => b.type)).toEqual(['paragraph']);
    expect(parseRichText('*Nghiêng* dòng thường').map((b) => b.type)).toEqual(['paragraph']);
  });
  it('ký hiệu không nối qua xuống dòng (mỗi dòng xét riêng)', () => {
    const blocks = parseRichText('**dòng 1\ndòng 2**');
    expect(blocks[0]!.type === 'paragraph' && blocks[0].lines.map(show)).toEqual(['**dòng 1', 'dòng 2**']);
  });
  it('dữ liệu CRLF, dòng trống thừa, rỗng', () => {
    expect(parseRichText('A\r\n\r\n\r\nB').map((b) => b.type)).toEqual(['paragraph', 'paragraph']);
    expect(parseRichText('')).toEqual([]);
    expect(parseRichText(' \n \n')).toEqual([]);
  });
  it('"-" giữa câu hoặc số năm đầu dòng không phải danh sách', () => {
    expect(parseRichText('Giáng Sinh - 2026').map((b) => b.type)).toEqual(['paragraph']);
    expect(parseRichText('2026 là năm thánh').map((b) => b.type)).toEqual(['paragraph']);
  });
});
