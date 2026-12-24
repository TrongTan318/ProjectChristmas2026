'use client';

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { RESULTS_NOTE_CLASS, RichText } from '@/components/site/RichText';
import type { Align } from '@/lib/rich-text';
import { listEnter, setAlign, toggleList as listEdit, toggleWrap, type Edit, type ListKind, type Marker } from '@/lib/rich-text-edit';

/**
 * Ô nhập "Ý nghĩa tác phẩm" có thanh công cụ kiểu Word. Nút chỉ chèn KÝ HIỆU vào văn bản thường
 * (xem `src/lib/rich-text.ts`) — giá trị gửi lên server vẫn là chữ thường trong <textarea name=...>.
 * Phím tắt Ctrl/⌘+B, Ctrl/⌘+I; Enter ở dòng danh sách tự thêm dấu đầu dòng (Enter ở dòng trống thì thoát danh sách).
 * Không bọc trong <label> của `Field` (nhãn bọc nút sẽ kích hoạt nút đầu tiên khi bấm vào nhãn).
 */
export function RichTextEditor({
  name,
  label,
  hint,
  defaultValue,
  maxLength,
  rows = 12,
  dark = false,
}: {
  name: string;
  label: string;
  hint?: string;
  defaultValue: string;
  maxLength: number;
  rows?: number;
  /** Xem trước trên nền tối (trang Kết quả) thay vì nền sáng của trang tác phẩm. */
  dark?: boolean;
}) {
  const id = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(defaultValue);
  const [preview, setPreview] = useState(true);

  /** Áp một thay đổi (từ `rich-text-edit`), giữ được Ctrl+Z nhờ execCommand, rồi đặt lại vùng chọn. */
  const apply = (edit: Edit) => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(edit.start, edit.end);
    const ok = typeof document.execCommand === 'function' && document.execCommand('insertText', false, edit.text);
    if (!ok) el.setRangeText(edit.text, edit.start, edit.end, 'end');
    el.setSelectionRange(edit.selStart, edit.selEnd);
    setValue(el.value);
  };

  const wrap = (m: Marker, placeholder: string) => {
    const el = ref.current;
    if (el) apply(toggleWrap(el.value, el.selectionStart, el.selectionEnd, m, placeholder));
  };

  const toggleList = (kind: ListKind) => {
    const el = ref.current;
    if (el) apply(listEdit(el.value, el.selectionStart, el.selectionEnd, kind));
  };

  const align = (a: Align) => {
    const el = ref.current;
    if (el) apply(setAlign(el.value, el.selectionStart, el.selectionEnd, a));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && !e.altKey && (e.key === 'b' || e.key === 'B')) {
      e.preventDefault();
      wrap('**', 'chữ đậm');
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && (e.key === 'i' || e.key === 'I')) {
      e.preventDefault();
      wrap('*', 'chữ nghiêng');
      return;
    }
    // Enter trong danh sách: tự thêm dấu đầu dòng. Bỏ qua khi đang gõ dấu tiếng Việt (bộ gõ Telex/VNI đang ghép chữ).
    if (e.key !== 'Enter' || e.shiftKey || mod || e.nativeEvent.isComposing) return;
    const el = e.currentTarget;
    const edit = listEnter(el.value, el.selectionStart, el.selectionEnd);
    if (!edit) return; // dòng thường → Enter bình thường
    e.preventDefault();
    apply(edit);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <label htmlFor={id} className="block text-sm font-medium text-zinc-800">
          {label}
        </label>
        <label className="inline-flex items-center gap-2 text-sm text-zinc-700">
          <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} className="h-4 w-4 accent-burgundy" />
          Xem trước
        </label>
      </div>

      <div className="overflow-hidden rounded-lg border border-zinc-300 bg-white shadow-sm focus-within:border-burgundy focus-within:ring-2 focus-within:ring-burgundy/20">
        <div role="toolbar" aria-label="Định dạng chữ" aria-controls={id} className="flex flex-wrap items-center gap-1 border-b border-zinc-200 bg-zinc-50 px-2 py-1.5">
          <ToolButton label="In đậm (Ctrl+B)" onClick={() => wrap('**', 'chữ đậm')}>
            <span className="text-base font-bold">B</span>
          </ToolButton>
          <ToolButton label="In nghiêng (Ctrl+I)" onClick={() => wrap('*', 'chữ nghiêng')}>
            <span className="font-serif text-base italic">I</span>
          </ToolButton>
          <ToolButton label="Tô vàng nhấn mạnh" onClick={() => wrap('==', 'điều muốn nhấn mạnh')}>
            <span className="rounded-sm bg-[linear-gradient(transparent_45%,rgb(212_175_55/0.6)_45%)] px-1 text-sm font-semibold">A</span>
          </ToolButton>
          <span aria-hidden className="mx-1 h-6 w-px bg-zinc-300" />
          <ToolButton label="Danh sách chấm tròn" onClick={() => toggleList('dot')}>
            <ListIcon mark="dot" />
          </ToolButton>
          <ToolButton label="Danh sách gạch đầu dòng" onClick={() => toggleList('dash')}>
            <ListIcon mark="dash" />
          </ToolButton>
          <ToolButton label="Danh sách đánh số" onClick={() => toggleList('num')}>
            <ListIcon mark="num" />
          </ToolButton>
          <span aria-hidden className="mx-1 h-6 w-px bg-zinc-300" />
          <ToolButton label="Căn trái (dòng đang chọn)" onClick={() => align('left')}>
            <AlignIcon mode="left" />
          </ToolButton>
          <ToolButton label="Căn giữa (dòng đang chọn)" onClick={() => align('center')}>
            <AlignIcon mode="center" />
          </ToolButton>
          <ToolButton label="Căn phải (dòng đang chọn)" onClick={() => align('right')}>
            <AlignIcon mode="right" />
          </ToolButton>
        </div>
        <textarea
          ref={ref}
          id={id}
          name={name}
          rows={rows}
          maxLength={maxLength}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
          aria-describedby={`${id}-hint`}
          className="block w-full resize-y border-0 bg-white px-3 py-2 text-sm leading-relaxed text-zinc-900 focus:outline-none"
        />
      </div>
      <p id={`${id}-hint`} className="text-xs text-zinc-500">
        {hint ?? 'Bôi đen chữ rồi bấm nút.'} Ký hiệu: **đậm**, *nghiêng*, ==tô vàng==; dòng bắt đầu bằng “• ”, “- ” hoặc “1. ” là danh sách;
        “[giữa] ” / “[phải] ” ở đầu dòng là căn giữa / căn phải dòng đó (nút căn lề tự chèn). Xuống dòng 2 lần để tách đoạn.
        <span className="float-right tabular-nums">
          {value.length.toLocaleString('vi-VN')}/{maxLength.toLocaleString('vi-VN')}
        </span>
      </p>

      {preview && (
        <div className={dark ? 'rounded-lg border border-[#D4AF37]/30 bg-[#1f0a09] p-4 sm:p-6' : 'rounded-lg border border-amber-200 bg-[#fbf6ea] p-4 sm:p-6'}>
          <p className={`mb-3 text-xs font-semibold tracking-wide uppercase ${dark ? 'text-[#E8CB6A]' : 'text-amber-800'}`}>
            {dark ? 'Xem trước — giống trên trang Kết quả' : 'Xem trước — giống trên trang tác phẩm'}
          </p>
          {value.trim() ? (
            dark ? (
              <RichText text={value} tone="dark" className={RESULTS_NOTE_CLASS} />
            ) : (
              <RichText text={value} className="text-lg leading-relaxed text-ink/85" />
            )
          ) : (
            <p className="text-sm text-zinc-500 italic">Chưa có nội dung.</p>
          )}
        </div>
      )}
    </div>
  );
}

function ToolButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      // Giữ nguyên vùng chữ đang bôi đen trong ô nhập khi bấm nút
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="grid h-9 min-w-9 place-items-center rounded-md px-2 text-zinc-800 hover:bg-zinc-200 focus-visible:outline-2 focus-visible:outline-burgundy active:bg-zinc-300"
    >
      {children}
    </button>
  );
}

function AlignIcon({ mode }: { mode: Align }) {
  // 4 vạch ngang: vạch dài cố định, vạch ngắn dồn sang trái / giữa / phải
  const short = mode === 'left' ? 'M4 10h10M4 18h10' : mode === 'center' ? 'M7 10h10M7 18h10' : 'M10 10h10M10 18h10';
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d={`M4 6h16M4 14h16 ${short}`} />
    </svg>
  );
}

function ListIcon({ mark }: { mark: 'dot' | 'dash' | 'num' }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M10 6h10M10 12h10M10 18h10" />
      {mark === 'dot' &&
        [6, 12, 18].map((y) => <circle key={y} cx="5" cy={y} r="1.3" fill="currentColor" stroke="none" />)}
      {mark === 'dash' && <path d="M3.5 6h3M3.5 12h3M3.5 18h3" />}
      {mark === 'num' && (
        <text x="3" y="9" fontSize="7" fill="currentColor" stroke="none" fontFamily="sans-serif">
          1
        </text>
      )}
      {mark === 'num' && (
        <text x="3" y="15" fontSize="7" fill="currentColor" stroke="none" fontFamily="sans-serif">
          2
        </text>
      )}
      {mark === 'num' && (
        <text x="3" y="21" fontSize="7" fill="currentColor" stroke="none" fontFamily="sans-serif">
          3
        </text>
      )}
    </svg>
  );
}
