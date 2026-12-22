/**
 * Danh sách / Excel phiếu đã bầu (`/admin/votes`) — logic thuần: bộ lọc, mô tả hình thức bầu,
 * tổng hợp theo lớp. Không import Next/Prisma.
 */
import { formatDateTime } from './format';

export type VoteSourceFilter = 'ONLINE' | 'PAPER';
export type VoteStatusFilter = 'VALID' | 'INVALIDATED';

export interface VoteFilters {
  serial?: number;
  productId?: string;
  status?: VoteStatusFilter;
  source?: VoteSourceFilter;
  suspicious: boolean;
}

export type VoteSearch = { product?: string; status?: string; source?: string; suspicious?: string; serial?: string };

/** Đọc bộ lọc từ query string; giá trị lạ bị bỏ qua (coi như không lọc). */
export function parseVoteFilters(sp: VoteSearch): VoteFilters {
  const serialText = sp.serial?.trim() ?? '';
  return {
    serial: /^\d{1,9}$/.test(serialText) ? Number(serialText) : undefined,
    productId: sp.product?.trim() || undefined,
    status: sp.status === 'VALID' || sp.status === 'INVALIDATED' ? sp.status : undefined,
    source: sp.source === 'ONLINE' || sp.source === 'PAPER' ? sp.source : undefined,
    suspicious: !!sp.suspicious,
  };
}

/** Query string của bộ lọc (giữ đúng tên tham số như form lọc). */
export function voteFilterQuery(sp: VoteSearch): URLSearchParams {
  const q = new URLSearchParams();
  for (const key of ['product', 'status', 'source', 'serial'] as const) {
    const v = sp[key]?.trim();
    if (v) q.set(key, v);
  }
  if (sp.suspicious) q.set('suspicious', '1');
  return q;
}

export const SOURCE_LABEL: Record<VoteSourceFilter, string> = { ONLINE: 'Online', PAPER: 'Trực tiếp' };

export interface VoteMethodInput {
  source: VoteSourceFilter;
  productId: string;
  recorderName: string | null;
  replacedOnlineProductId: string | null;
  replacedOnlineLabel: string | null;
  replacedOnlineAt: Date | null;
}

/** Cột "Hình thức" + "Chi tiết" của Excel phiếu đã bầu. */
export function describeVoteMethod(v: VoteMethodInput): { method: string; detail: string } {
  if (v.source === 'ONLINE') return { method: SOURCE_LABEL.ONLINE, detail: 'Người bầu quét QR hoặc nhập mã trên website' };
  let detail = 'Admin quét QR / nhập mã tại trang Quét phiếu giấy';
  if (v.replacedOnlineProductId) {
    const at = v.replacedOnlineAt ? ` lúc ${formatDateTime(v.replacedOnlineAt)}` : '';
    detail +=
      v.replacedOnlineProductId === v.productId
        ? ` · Đã bầu online cùng lớp${at}`
        : ` · Thay phiếu online cho ${v.replacedOnlineLabel ?? '(lớp đã xóa)'}${at}`;
  }
  return { method: SOURCE_LABEL.PAPER, detail };
}

export interface VoteSummaryRow {
  productId: string;
  online: number;
  paper: number;
  /** Trong số phiếu trực tiếp: số phiếu đã thay lượt bầu online (của bất kỳ lớp nào). */
  paperReplacedOnline: number;
  total: number;
}

/** Tổng hợp phiếu hợp lệ theo lớp, giữ thứ tự `productIds` (lớp không có phiếu vẫn có dòng 0). */
export function summarizeVotes(
  productIds: string[],
  votes: { productId: string; status: VoteStatusFilter; source: VoteSourceFilter; replacedOnlineProductId: string | null }[],
): VoteSummaryRow[] {
  const rows = new Map<string, VoteSummaryRow>(
    productIds.map((id) => [id, { productId: id, online: 0, paper: 0, paperReplacedOnline: 0, total: 0 }]),
  );
  for (const v of votes) {
    if (v.status !== 'VALID') continue;
    let row = rows.get(v.productId);
    if (!row) {
      row = { productId: v.productId, online: 0, paper: 0, paperReplacedOnline: 0, total: 0 };
      rows.set(v.productId, row);
    }
    if (v.source === 'ONLINE') row.online++;
    else {
      row.paper++;
      if (v.replacedOnlineProductId) row.paperReplacedOnline++;
    }
    row.total++;
  }
  return [...rows.values()];
}

/* ---------- Excel toàn bộ phiếu (mỗi phiếu đã in một dòng) ---------- */

export const TICKET_STATES = [
  'Chưa dùng',
  'Đã bầu online',
  'Đã quét giấy',
  'Giấy thay online lớp khác',
  'Giấy xác nhận online cùng lớp',
  'Lượt bầu đã hủy',
  'Phiếu vô hiệu',
  'Đã dùng, không có lượt bầu',
] as const;
export type TicketState = (typeof TICKET_STATES)[number];

export interface TicketInput {
  tokenStatus: 'ACTIVE' | 'USED' | 'REVOKED';
  vote: {
    status: VoteStatusFilter;
    source: VoteSourceFilter;
    productId: string;
    createdAt: Date;
    recordedById: string | null;
    replacedOnlineProductId: string | null;
    replacedOnlineAt: Date | null;
  } | null;
}

export interface TicketFacts {
  state: TicketState;
  /** Lượt bầu online (kể cả lượt đã bị phiếu giấy thay). */
  online: { productId: string; at: Date | null } | null;
  /** Lượt quét ở trang admin (phiếu giấy). */
  admin: { productId: string; recordedById: string | null; at: Date } | null;
  /** Lớp đang thực sự nhận phiếu (lượt bầu hợp lệ, phiếu không vô hiệu — cùng cách đếm với bảng xếp hạng); null = không tính. */
  countedProductId: string | null;
}

/** Tình trạng + thông tin online / quét admin của một phiếu đã in. */
export function ticketFacts(t: TicketInput): TicketFacts {
  const v = t.vote;
  const online = !v
    ? null
    : v.source === 'ONLINE'
      ? { productId: v.productId, at: v.createdAt }
      : v.replacedOnlineProductId
        ? { productId: v.replacedOnlineProductId, at: v.replacedOnlineAt }
        : null;
  const admin = v && v.source === 'PAPER' ? { productId: v.productId, recordedById: v.recordedById, at: v.createdAt } : null;
  const counted = v && v.status === 'VALID' && t.tokenStatus !== 'REVOKED' ? v.productId : null;

  let state: TicketState;
  if (t.tokenStatus === 'REVOKED') state = 'Phiếu vô hiệu';
  else if (!v) state = t.tokenStatus === 'ACTIVE' ? 'Chưa dùng' : 'Đã dùng, không có lượt bầu';
  else if (v.status === 'INVALIDATED') state = 'Lượt bầu đã hủy';
  else if (v.source === 'ONLINE') state = 'Đã bầu online';
  else if (!v.replacedOnlineProductId) state = 'Đã quét giấy';
  else state = v.replacedOnlineProductId === v.productId ? 'Giấy xác nhận online cùng lớp' : 'Giấy thay online lớp khác';

  return { state, online, admin, countedProductId: counted };
}

/** Đếm số phiếu theo tình trạng, giữ thứ tự TICKET_STATES (bỏ tình trạng 0 phiếu, trừ "Chưa dùng"). */
export function countTicketStates(states: TicketState[]): { state: TicketState; count: number }[] {
  const m = new Map<TicketState, number>();
  for (const s of states) m.set(s, (m.get(s) ?? 0) + 1);
  return TICKET_STATES.filter((s) => s === 'Chưa dùng' || m.has(s)).map((s) => ({ state: s, count: m.get(s) ?? 0 }));
}
