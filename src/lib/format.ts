const TZ = 'Asia/Ho_Chi_Minh';

export function formatDateTime(date: Date | string | null | undefined): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(date));
}

export function formatDate(date: Date | string | null | undefined): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('vi-VN', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).format(
    new Date(date),
  );
}

/** Ngày và tháng (giờ Việt Nam) cho tờ lịch nhỏ: { day: '26', month: '10' }. */
export function dateParts(date: Date | string): { day: string; month: string } {
  const parts = new Intl.DateTimeFormat('vi-VN', { timeZone: TZ, day: '2-digit', month: '2-digit' }).formatToParts(new Date(date));
  return {
    day: parts.find((p) => p.type === 'day')?.value ?? '',
    month: parts.find((p) => p.type === 'month')?.value ?? '',
  };
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat('vi-VN').format(n);
}

/** Giá trị cho <input type="datetime-local"> theo giờ Việt Nam. */
export function toLocalInput(date: Date | null | undefined): string {
  if (!date) return '';
  const shifted = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 16);
}

/** Đọc giá trị datetime-local (giờ Việt Nam) thành Date UTC. */
export function fromLocalInput(value: string): Date | null {
  if (!value) return null;
  const d = new Date(`${value}:00+07:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function slugify(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ');
}

/** "Lớp · Tên đội"; tên đội không bắt buộc → chỉ "Lớp". */
export function teamLabel(team: { className: string; name: string | null }): string {
  return [team.className.trim(), team.name?.trim()].filter(Boolean).join(' · ');
}

/** Trình duyệt gửi xuống dòng của textarea dạng CRLF → chuẩn hóa về "\n" trước khi lưu. */
export function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/**
 * Chữ ngắn nhiều dòng do admin nhập (vd. "Mô tả ngắn"): giữ chỗ xuống dòng admin muốn, nhưng dọn
 * CRLF, khoảng trắng cuối dòng, nhiều dòng trống liền nhau (tối đa 1 dòng trống) và dòng trống đầu/cuối.
 */
export function normalizeMultiline(text: string): string {
  return normalizeNewlines(text)
    .split('\n')
    .map((l) => l.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Gộp thành một dòng (mô tả khi chia sẻ link, thẻ meta): mọi xuống dòng / khoảng trắng liền nhau → 1 dấu cách. */
export function singleLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Tách đoạn theo dòng trống (nhận cả CRLF có sẵn trong DB), bỏ đoạn rỗng. */
export function splitParagraphs(text: string): string[] {
  return normalizeNewlines(text)
    .split(/\n[ \t]*\n/)
    .map((p) => p.replace(/^\n+|\n+$/g, ''))
    .filter((p) => p.trim() !== '');
}
