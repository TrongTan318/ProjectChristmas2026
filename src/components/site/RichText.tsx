import { Fragment } from 'react';
import { parseRichText, type Align, type InlineNode, type RichBlock } from '@/lib/rich-text';
import { cn } from '@/lib/format';

/**
 * Hiển thị văn bản có ký hiệu định dạng (xem `src/lib/rich-text.ts`) bằng phần tử React — KHÔNG dùng HTML thô,
 * mọi chữ đều được React tự thoát nên nội dung admin nhập không thể chèn mã. Dùng chung cho trang khách và
 * khung "Xem trước" ở admin (không có 'use client' / 'server-only').
 */
export function RichText({ text, className, tone = 'light' }: { text: string; className?: string; tone?: Tone }) {
  const blocks = parseRichText(text);
  if (!blocks.length) return null;
  return (
    <div className={cn('space-y-4', tone === 'dark' && '[&_strong]:text-gold-light', className)}>
      {blocks.map((b, i) => <Block key={i} block={b} />)}
    </div>
  );
}

/** Kiểu chữ ghi chú trang Kết quả (dùng chung cho trang khách và xem trước ở admin). */
export const RESULTS_NOTE_CLASS = 'text-base leading-relaxed text-ivory/85 sm:text-lg';

/** Tông nền: `light` (trang tác phẩm, nền sáng) / `dark` (trang Kết quả, nền tối — chữ đậm màu vàng). */
export type Tone = 'light' | 'dark';

const ALIGN_CLASS: Record<Align, string> = { left: '', center: 'text-center text-balance', right: 'text-right' };

function Lines({ lines }: { lines: InlineNode[][] }) {
  return lines.map((line, i) => (
    <Fragment key={i}>
      {i > 0 && <br />}
      <Inline nodes={line} />
    </Fragment>
  ));
}

function Block({ block }: { block: RichBlock }) {
  if (block.type === 'paragraph') {
    // Cả đoạn căn trái (phần lớn nội dung, dữ liệu cũ) → giữ nguyên 1 thẻ <p> như trước
    if (block.align.every((a) => a === 'left')) {
      return (
        <p>
          <Lines lines={block.lines} />
        </p>
      );
    }
    // Có dòng căn giữa / phải → gom các dòng liền nhau cùng kiểu căn thành từng khối, không chèn khoảng cách đoạn
    const runs: { align: Align; lines: InlineNode[][] }[] = [];
    block.lines.forEach((line, i) => {
      const align = block.align[i] ?? 'left';
      const last = runs.at(-1);
      if (last && last.align === align) last.lines.push(line);
      else runs.push({ align, lines: [line] });
    });
    return (
      <div>
        {runs.map((run, i) => (
          <p key={i} className={ALIGN_CLASS[run.align]}>
            <Lines lines={run.lines} />
          </p>
        ))}
      </div>
    );
  }
  if (block.type === 'ordered') {
    return (
      <ol start={block.start} className="list-decimal space-y-2 pl-7 marker:font-semibold marker:text-gold-dark">
        {block.items.map((item, i) => (
          <li key={i} className="pl-1">
            <Inline nodes={item} />
          </li>
        ))}
      </ol>
    );
  }
  if (block.style === 'dot') {
    return (
      <ul className="list-disc space-y-2 pl-7 marker:text-gold-dark">
        {block.items.map((item, i) => (
          <li key={i} className="pl-1">
            <Inline nodes={item} />
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="space-y-2 pl-7">
      {block.items.map((item, i) => (
        <li key={i} className="relative pl-1 before:absolute before:-left-5 before:font-semibold before:text-gold-dark before:content-['–']">
          <Inline nodes={item} />
        </li>
      ))}
    </ul>
  );
}

function Inline({ nodes }: { nodes: InlineNode[] }) {
  return (
    <>
      {nodes.map((n, i) => {
        if (n.type === 'text') return <Fragment key={i}>{n.text}</Fragment>;
        if (n.type === 'bold')
          return (
            <strong key={i} className="font-semibold text-burgundy-dark">
              <Inline nodes={n.children} />
            </strong>
          );
        if (n.type === 'italic')
          return (
            <em key={i}>
              <Inline nodes={n.children} />
            </em>
          );
        // Tô vàng kiểu bút dạ quang: nửa dưới dòng chữ, xuống dòng vẫn liền mạch
        return (
          <mark
            key={i}
            // bg-transparent: bỏ nền vàng chói mặc định của thẻ <mark>, chỉ giữ vệt bút dạ quang
            className="rounded-[0.15em] bg-transparent bg-[linear-gradient(transparent_50%,rgb(212_175_55/0.45)_50%)] px-[0.12em] text-inherit [box-decoration-break:clone]"
          >
            <Inline nodes={n.children} />
          </mark>
        );
      })}
    </>
  );
}
