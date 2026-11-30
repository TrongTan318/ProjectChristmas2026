import { describe, expect, it } from 'vitest';
import { normalizeMultiline, normalizeNewlines, singleLine, splitParagraphs } from '@/lib/format';

describe('normalizeMultiline (Mô tả ngắn)', () => {
  it('giữ chỗ xuống dòng admin nhấn Enter', () => {
    expect(normalizeMultiline('Hưởng ứng lời phát động,\nlớp giáo lý Rước Lễ 1')).toBe('Hưởng ứng lời phát động,\nlớp giáo lý Rước Lễ 1');
  });
  it('CRLF từ trình duyệt → LF; bỏ khoảng trắng cuối dòng', () => {
    expect(normalizeMultiline('Dòng 1   \r\nDòng 2\t\r\n')).toBe('Dòng 1\nDòng 2');
  });
  it('nhiều dòng trống liền nhau → còn 1 dòng trống; bỏ dòng trống đầu / cuối', () => {
    expect(normalizeMultiline('\n\nA\n\n\n\n\nB\n\n')).toBe('A\n\nB');
    expect(normalizeMultiline('A\n \n  \nB')).toBe('A\n\nB');
  });
  it('giữ khoảng trắng đầu dòng bên trong và chữ tiếng Việt', () => {
    expect(normalizeMultiline('Đêm Thánh\n  Vô Cùng')).toBe('Đêm Thánh\n  Vô Cùng');
  });
  it('rỗng / toàn khoảng trắng → chuỗi rỗng', () => {
    expect(normalizeMultiline('')).toBe('');
    expect(normalizeMultiline(' \r\n \n')).toBe('');
  });
});

describe('singleLine (mô tả khi chia sẻ link)', () => {
  it('gộp xuống dòng và khoảng trắng liền nhau thành 1 dấu cách', () => {
    expect(singleLine('Hưởng ứng,\nlớp Rước Lễ 1\n\n  gồm 22 bạn ')).toBe('Hưởng ứng, lớp Rước Lễ 1 gồm 22 bạn');
  });
});

describe('normalizeNewlines', () => {
  it('CRLF / CR → LF', () => {
    expect(normalizeNewlines('a\r\nb\rc\nd')).toBe('a\nb\nc\nd');
  });
});

describe('splitParagraphs', () => {
  it('tách theo dòng trống, giữ xuống dòng đơn trong đoạn', () => {
    expect(splitParagraphs('Đoạn 1\n\nĐoạn 2 dòng a\nĐoạn 2 dòng b')).toEqual(['Đoạn 1', 'Đoạn 2 dòng a\nĐoạn 2 dòng b']);
  });
  it('nhận dữ liệu CRLF do trình duyệt gửi (lỗi cũ: cả nội dung thành 1 đoạn)', () => {
    expect(splitParagraphs('A\r\n\r\nB\r\nB2\r\n\r\nC')).toEqual(['A', 'B\nB2', 'C']);
  });
  it('dòng trống có khoảng trắng, nhiều dòng trống liền nhau, đầu/cuối thừa', () => {
    expect(splitParagraphs('\n\nA\n  \nB\n\n\n\nC\n\n')).toEqual(['A', 'B', 'C']);
  });
  it('rỗng → không có đoạn nào', () => {
    expect(splitParagraphs('')).toEqual([]);
    expect(splitParagraphs(' \r\n \n')).toEqual([]);
  });
});
