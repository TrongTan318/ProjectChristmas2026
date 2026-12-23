import 'server-only';
import type { TokenStatus } from '@prisma/client';
import ExcelJS from 'exceljs';
import QRCode from 'qrcode';
import { formatSerial, formatToken } from '@/domain/token';
import { formatDateTime, teamLabel } from '@/lib/format';
import { countTicketStates, describeVoteMethod, summarizeVotes, ticketFacts, type VoteFilters } from '@/lib/vote-report';
import type { Contest } from '../contest';
import { prisma } from '../db';
import { getResults } from '../services/results';
import { suspiciousIpHashes, voteWhere } from '../services/vote-list';
import type { GeneratedBallot } from '../services/tokens';

const HEADER_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF6D1A2B' } };
const STATUS_TOKEN = { ACTIVE: 'Chưa dùng', USED: 'Đã dùng', REVOKED: 'Vô hiệu' } as const;

function styleHeader(sheet: ExcelJS.Worksheet) {
  const row = sheet.getRow(1);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = HEADER_FILL;
  row.alignment = { vertical: 'middle' };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
}

export async function buildResultsWorkbook(contest: Contest): Promise<Buffer> {
  const results = await getResults(contest.id);
  const wb = new ExcelJS.Workbook();
  wb.creator = contest.organizer;
  wb.created = new Date();

  const summary = wb.addWorksheet('Tổng quan');
  summary.columns = [{ header: 'Chỉ số', key: 'k', width: 32 }, { header: 'Giá trị', key: 'v', width: 24 }];
  summary.addRows([
    { k: 'Cuộc thi', v: contest.name },
    { k: 'Đơn vị tổ chức', v: contest.organizer },
    { k: 'Thời điểm xuất', v: formatDateTime(new Date()) },
    { k: 'Tổng số phiếu phát hành', v: results.totals.issued },
    { k: 'Phiếu đã dùng', v: results.totals.used },
    { k: 'Phiếu còn lại', v: results.totals.remaining },
    { k: 'Phiếu bầu hợp lệ', v: results.totals.validVotes },
    { k: 'Phiếu bầu bị hủy', v: results.totals.invalidVotes },
  ]);
  styleHeader(summary);

  const ranking = wb.addWorksheet('Xếp hạng');
  ranking.columns = [
    { header: 'Hạng', key: 'rank', width: 8 },
    { header: 'Sản phẩm', key: 'name', width: 40 },
    { header: 'Đội', key: 'team', width: 26 },
    { header: 'Lớp', key: 'cls', width: 14 },
    { header: 'Số phiếu', key: 'votes', width: 12 },
    { header: 'Tỷ lệ (%)', key: 'pct', width: 12 },
  ];
  for (const r of results.ranking) {
    ranking.addRow({ rank: r.rank, name: r.name, team: r.teamName, cls: r.className, votes: r.votes, pct: Number(r.percent.toFixed(2)) });
  }
  styleHeader(ranking);

  // Kết quả: phiếu vô hiệu coi như không tồn tại (cả lượt bầu gắn với chúng).
  const votes = await prisma.vote.findMany({
    where: { contestId: contest.id, deletedAt: null, token: { status: { not: 'REVOKED' } } },
    orderBy: { createdAt: 'asc' },
    include: { token: { select: { serial: true } }, product: { select: { name: true } } },
  });
  const detail = wb.addWorksheet('Chi tiết phiếu bầu');
  detail.columns = [
    { header: 'Seri phiếu', key: 'serial', width: 12 },
    { header: 'Thời gian', key: 'time', width: 20 },
    { header: 'Sản phẩm', key: 'product', width: 40 },
    { header: 'Trạng thái', key: 'status', width: 12 },
    { header: 'Lý do hủy', key: 'reason', width: 32 },
  ];
  for (const v of votes) {
    detail.addRow({
      serial: formatSerial(v.token.serial),
      time: formatDateTime(v.createdAt),
      product: v.product.name,
      status: v.status === 'VALID' ? 'Hợp lệ' : 'Đã hủy',
      reason: v.invalidReason ?? '',
    });
  }
  styleHeader(detail);

  const tokens = await prisma.voteToken.findMany({
    where: { contestId: contest.id, deletedAt: null, status: { not: 'REVOKED' } },
    orderBy: { serial: 'asc' },
    include: { batch: { select: { label: true } } },
  });
  const tokenSheet = wb.addWorksheet('Danh sách phiếu');
  tokenSheet.columns = [
    { header: 'Seri', key: 'serial', width: 10 },
    { header: 'Lô', key: 'batch', width: 28 },
    { header: 'Trạng thái', key: 'status', width: 12 },
    { header: 'Thời điểm dùng', key: 'used', width: 20 },
  ];
  for (const t of tokens) {
    tokenSheet.addRow({
      serial: formatSerial(t.serial),
      batch: t.batch.label,
      status: STATUS_TOKEN[t.status],
      used: t.usedAt ? formatDateTime(t.usedAt) : '',
    });
  }
  styleHeader(tokenSheet);

  return Buffer.from(await wb.xlsx.writeBuffer());
}

const VOTE_STATUS = { VALID: 'Hợp lệ', INVALIDATED: 'Đã hủy' } as const;

/**
 * Excel phiếu đã bầu theo bộ lọc của /admin/votes: mỗi lượt bầu một dòng (hình thức Online / Trực
 * tiếp + chi tiết), và tổng hợp phiếu hợp lệ theo lớp. Không có mã phiếu (DB chỉ lưu HMAC).
 */
export async function buildVotesWorkbook(contest: Contest, filters: VoteFilters): Promise<Buffer> {
  const where = voteWhere(contest.id, filters, filters.suspicious ? await suspiciousIpHashes(contest.id) : []);
  const [votes, products] = await Promise.all([
    prisma.vote.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        productId: true,
        status: true,
        source: true,
        createdAt: true,
        invalidReason: true,
        replacedOnlineProductId: true,
        replacedOnlineAt: true,
        token: { select: { serial: true, status: true } },
        recordedBy: { select: { name: true } },
      },
    }),
    // Cả sản phẩm đã ẩn / xóa mềm: lượt bầu và lớp online cũ có thể trỏ tới.
    prisma.product.findMany({
      where: { contestId: contest.id },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, deletedAt: true, team: { select: { className: true, name: true } } },
    }),
  ]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const label = (id: string | null) => {
    const p = id ? byId.get(id) : undefined;
    return p ? (p.team ? teamLabel(p.team) : p.name) : '';
  };

  const wb = new ExcelJS.Workbook();
  wb.creator = contest.organizer;
  wb.created = new Date();

  const sheet = wb.addWorksheet('Phiếu đã bầu');
  sheet.columns = [
    { header: 'STT', key: 'no', width: 7 },
    { header: 'Số seri', key: 'serial', width: 10 },
    { header: 'Thời gian bầu', key: 'time', width: 19 },
    { header: 'Lớp · Đội', key: 'team', width: 26 },
    { header: 'Sản phẩm', key: 'product', width: 34 },
    { header: 'Hình thức', key: 'method', width: 12 },
    { header: 'Chi tiết', key: 'detail', width: 62 },
    { header: 'Người ghi phiếu', key: 'recorder', width: 20 },
    { header: 'Trạng thái', key: 'status', width: 11 },
    { header: 'Lý do hủy', key: 'reason', width: 30 },
  ];
  votes.forEach((v, i) => {
    const m = describeVoteMethod({
      source: v.source,
      productId: v.productId,
      recorderName: v.recordedBy?.name ?? null,
      replacedOnlineProductId: v.replacedOnlineProductId,
      replacedOnlineLabel: label(v.replacedOnlineProductId) || null,
      replacedOnlineAt: v.replacedOnlineAt,
    });
    const row = sheet.addRow({
      no: i + 1,
      serial: formatSerial(v.token.serial),
      time: formatDateTime(v.createdAt),
      team: label(v.productId),
      product: byId.get(v.productId)?.name ?? '',
      method: m.method,
      detail: m.detail,
      recorder: v.source === 'PAPER' ? (v.recordedBy?.name ?? '') : '',
      status: VOTE_STATUS[v.status],
      reason: v.invalidReason ?? '',
    });
    if (v.status === 'INVALIDATED') row.font = { color: { argb: 'FF9C0006' } };
  });
  styleHeader(sheet);
  sheet.autoFilter = { from: 'A1', to: 'J1' };

  const summary = wb.addWorksheet('Tổng hợp theo lớp');
  summary.columns = [
    { header: 'Lớp · Đội', key: 'team', width: 28 },
    { header: 'Sản phẩm', key: 'product', width: 34 },
    { header: 'Online', key: 'online', width: 10 },
    { header: 'Trực tiếp', key: 'paper', width: 11 },
    { header: 'Trong đó thay từ online', key: 'replaced', width: 22 },
    { header: 'Tổng hợp lệ', key: 'total', width: 13 },
  ];
  const listed = filters.productId ? [filters.productId] : products.filter((p) => !p.deletedAt).map((p) => p.id);
  // Phiếu vô hiệu coi như không tồn tại trong tổng hợp.
  const rows = summarizeVotes(
    listed,
    votes.filter((v) => v.token.status !== 'REVOKED'),
  );
  // Ghi số trực tiếp (không công thức): xem trên điện thoại / Zalo cũng đủ số, kể cả số 0.
  for (const r of rows) {
    summary.addRow({
      team: label(r.productId),
      product: byId.get(r.productId)?.name ?? '',
      online: r.online,
      paper: r.paper,
      replaced: r.paperReplacedOnline,
      total: r.total,
    });
  }
  const totalRow = summary.addRow({
    team: 'Tổng cộng',
    online: rows.reduce((t, r) => t + r.online, 0),
    paper: rows.reduce((t, r) => t + r.paper, 0),
    replaced: rows.reduce((t, r) => t + r.paperReplacedOnline, 0),
    total: rows.reduce((t, r) => t + r.total, 0),
  });
  totalRow.font = { bold: true };
  styleHeader(summary);
  const note = summary.addRow([]);
  note.getCell(1).value = `Chỉ đếm phiếu hợp lệ trong bộ lọc đã chọn. Xuất lúc ${formatDateTime(new Date())}.`;
  note.getCell(1).font = { italic: true, color: { argb: 'FF666666' } };

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Các cột chung của danh sách phiếu (STT luôn là cột đầu tiên). */
const TOKEN_COLUMNS: Partial<ExcelJS.Column>[] = [
  { header: 'STT', key: 'no', width: 7 },
  { header: 'Số seri', key: 'serial', width: 10 },
  { header: 'Trạng thái', key: 'status', width: 12 },
  { header: 'Lô', key: 'batch', width: 28 },
  { header: 'Thời điểm dùng', key: 'used', width: 20 },
  { header: 'Bình chọn cho', key: 'product', width: 40 },
];

/**
 * Excel kèm lô phiếu vừa tạo — có mã nhập tay và ảnh QR.
 * Chỉ tạo được trong request sinh lô (mã gốc không lưu DB), giống PDF phiếu.
 */
export async function buildBatchWorkbook(
  ballots: GeneratedBallot[],
  info: { batchLabel: string; baseUrl: string; organizer: string },
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = info.organizer;
  wb.created = new Date();
  const sheet = wb.addWorksheet('Phiếu bình chọn');
  sheet.columns = [
    ...TOKEN_COLUMNS,
    { header: 'Mã vote thủ công', key: 'code', width: 18 },
    { header: 'Mã QR', key: 'qr', width: 14 },
  ];
  styleHeader(sheet);

  const base = info.baseUrl.replace(/\/$/, '');
  const QR_PX = 90;
  for (let i = 0; i < ballots.length; i++) {
    const b = ballots[i]!;
    const row = sheet.addRow({
      no: i + 1,
      serial: formatSerial(b.serial),
      status: STATUS_TOKEN.ACTIVE,
      batch: info.batchLabel,
      used: '',
      product: '',
      code: formatToken(b.token),
    });
    row.height = QR_PX * 0.75 + 6; // điểm (pt) ≈ px × 0,75
    row.alignment = { vertical: 'middle' };
    row.getCell('code').font = { bold: true, size: 12, name: 'Consolas' };

    const png = await QRCode.toBuffer(`${base}/v/${b.token}`, { errorCorrectionLevel: 'M', margin: 1, width: QR_PX * 2 });
    const imageId = wb.addImage({ buffer: png as unknown as ExcelJS.Buffer, extension: 'png' });
    // Cột QR là cột thứ 8 (chỉ số 7), dòng dữ liệu bắt đầu từ chỉ số 1.
    sheet.addImage(imageId, { tl: { col: 7.1, row: row.number - 1 + 0.05 }, ext: { width: QR_PX, height: QR_PX }, editAs: 'oneCell' });
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Excel tất cả phiếu của cuộc thi, lọc theo trạng thái (không có mã — DB chỉ lưu HMAC). */
export async function buildTokensWorkbook(contest: Contest, status?: TokenStatus): Promise<Buffer> {
  const tokens = await prisma.voteToken.findMany({
    where: { contestId: contest.id, deletedAt: null, status },
    orderBy: { serial: 'asc' },
    include: {
      batch: { select: { label: true } },
      vote: { select: { status: true, product: { select: { name: true } } } },
    },
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = contest.organizer;
  wb.created = new Date();
  const sheet = wb.addWorksheet(status ? `Phiếu ${STATUS_TOKEN[status].toLowerCase()}` : 'Tất cả phiếu');
  sheet.columns = TOKEN_COLUMNS;
  tokens.forEach((t, i) => {
    sheet.addRow({
      no: i + 1,
      serial: formatSerial(t.serial),
      status: STATUS_TOKEN[t.status],
      batch: t.batch.label,
      used: t.usedAt ? formatDateTime(t.usedAt) : '',
      product: t.vote ? `${t.vote.product.name}${t.vote.status === 'INVALIDATED' ? ' (đã hủy)' : ''}` : '',
    });
  });
  styleHeader(sheet);

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/**
 * Excel toàn bộ phiếu đã in (trang Quét phiếu giấy): mỗi phiếu một dòng, có 2 cột riêng "Bầu online"
 * và "Quét ở admin" (phiếu giấy thay online thì có cả hai), lớp được tính, tình trạng; kèm thống kê
 * theo tình trạng và tổng hợp theo lớp. Không có mã phiếu (DB chỉ lưu HMAC).
 */
export async function buildAllTicketsWorkbook(contest: Contest): Promise<Buffer> {
  const [tokens, products] = await Promise.all([
    prisma.voteToken.findMany({
      where: { contestId: contest.id, deletedAt: null },
      orderBy: { serial: 'asc' },
      select: {
        serial: true,
        status: true,
        revokeReason: true,
        revokedAt: true,
        batch: { select: { label: true } },
        vote: {
          select: {
            status: true,
            source: true,
            productId: true,
            createdAt: true,
            recordedById: true,
            replacedOnlineProductId: true,
            replacedOnlineAt: true,
            invalidReason: true,
            invalidatedAt: true,
            deletedAt: true,
            recordedBy: { select: { name: true } },
            invalidatedBy: { select: { name: true } },
          },
        },
      },
    }),
    prisma.product.findMany({
      where: { contestId: contest.id },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, deletedAt: true, team: { select: { className: true, name: true } } },
    }),
  ]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const label = (id: string | null | undefined) => {
    const p = id ? byId.get(id) : undefined;
    return p ? (p.team ? teamLabel(p.team) : p.name) : '';
  };
  const time = (d: Date | null | undefined) => (d ? formatDateTime(d) : '');

  const wb = new ExcelJS.Workbook();
  wb.creator = contest.organizer;
  wb.created = new Date();

  const sheet = wb.addWorksheet('Toàn bộ phiếu');
  sheet.columns = [
    { header: 'STT', key: 'no', width: 7 },
    { header: 'Số seri', key: 'serial', width: 9 },
    { header: 'Lô', key: 'batch', width: 22 },
    { header: 'Tình trạng', key: 'state', width: 28 },
    { header: 'Bầu online', key: 'online', width: 11 },
    { header: 'Chi tiết online', key: 'onlineDetail', width: 34 },
    { header: 'Quét ở admin', key: 'admin', width: 13 },
    { header: 'Chi tiết quét', key: 'adminDetail', width: 42 },
    { header: 'Lớp được tính', key: 'counted', width: 26 },
    { header: 'Sản phẩm', key: 'product', width: 30 },
    { header: 'Lý do vô hiệu', key: 'revokeReason', width: 26 },
    { header: 'Lý do hủy lượt bầu', key: 'invalidReason', width: 26 },
    { header: 'Người hủy', key: 'invalidatedBy', width: 16 },
    { header: 'Thời điểm hủy', key: 'invalidatedAt', width: 17 },
  ];

  const facts: ReturnType<typeof ticketFacts>[] = [];
  const countedVotes: Parameters<typeof summarizeVotes>[1] = [];
  tokens.forEach((t, i) => {
    const v = t.vote && !t.vote.deletedAt ? t.vote : null;
    const f = ticketFacts({ tokenStatus: t.status, vote: v });
    facts.push(f);
    if (v && t.status !== 'REVOKED') countedVotes.push(v);
    const row = sheet.addRow({
      no: i + 1,
      serial: formatSerial(t.serial),
      batch: t.batch.label,
      state: f.state,
      online: f.online ? 'Có' : 'Không',
      onlineDetail: f.online ? [label(f.online.productId), time(f.online.at)].filter(Boolean).join(' · ') : '',
      admin: f.admin ? 'Có' : 'Không',
      adminDetail: f.admin ? [label(f.admin.productId), v?.recordedBy?.name ?? '', time(f.admin.at)].filter(Boolean).join(' · ') : '',
      counted: f.countedProductId ? label(f.countedProductId) : '',
      product: f.countedProductId ? (byId.get(f.countedProductId)?.name ?? '') : '',
      revokeReason: t.status === 'REVOKED' ? (t.revokeReason ?? '') : '',
      invalidReason: v?.status === 'INVALIDATED' ? (v.invalidReason ?? '') : '',
      invalidatedBy: v?.status === 'INVALIDATED' ? (v.invalidatedBy?.name ?? '') : '',
      invalidatedAt: v?.status === 'INVALIDATED' ? time(v.invalidatedAt) : '',
    });
    if (f.online) row.getCell('online').font = { bold: true, color: { argb: 'FF1D4ED8' } };
    if (f.admin) row.getCell('admin').font = { bold: true, color: { argb: 'FFB45309' } };
    if (f.state === 'Lượt bầu đã hủy' || f.state === 'Phiếu vô hiệu') row.getCell('state').font = { color: { argb: 'FF9C0006' } };
  });
  styleHeader(sheet);
  sheet.autoFilter = { from: 'A1', to: 'N1' };
  sheet.views = [{ state: 'frozen', xSplit: 2, ySplit: 1 }];

  const stats = wb.addWorksheet('Thống kê');
  stats.columns = [
    { header: 'Tình trạng', key: 'state', width: 34 },
    { header: 'Số phiếu', key: 'count', width: 12 },
    { header: 'Tỷ lệ', key: 'pct', width: 10 },
  ];
  const total = tokens.length;
  const pct = (n: number) => (total ? n / total : 0);
  for (const s of countTicketStates(facts.map((f) => f.state))) stats.addRow({ state: s.state, count: s.count, pct: pct(s.count) });
  stats.addRow({});
  const extra: [string, number][] = [
    ['Tổng số phiếu đã in', total],
    ['Phiếu đã dùng (có lượt bầu)', facts.filter((f) => f.state !== 'Chưa dùng' && f.state !== 'Phiếu vô hiệu').length],
    ['Bầu online = Có', facts.filter((f) => f.online).length],
    ['Quét ở admin = Có', facts.filter((f) => f.admin).length],
    ['Có cả online và quét admin', facts.filter((f) => f.online && f.admin).length],
    ['Phiếu được tính (hợp lệ)', facts.filter((f) => f.countedProductId).length],
  ];
  for (const [k, n] of extra) {
    const r = stats.addRow({ state: k, count: n, pct: pct(n) });
    if (k === 'Tổng số phiếu đã in') r.font = { bold: true };
  }
  stats.getColumn('pct').numFmt = '0.0%';
  styleHeader(stats);

  const summary = wb.addWorksheet('Tổng hợp theo lớp');
  summary.columns = [
    { header: 'Lớp · Đội', key: 'team', width: 28 },
    { header: 'Sản phẩm', key: 'product', width: 34 },
    { header: 'Online', key: 'online', width: 10 },
    { header: 'Trực tiếp', key: 'paper', width: 11 },
    { header: 'Trong đó thay từ online', key: 'replaced', width: 22 },
    { header: 'Tổng hợp lệ', key: 'total', width: 13 },
  ];
  const rows = summarizeVotes(
    products.filter((p) => !p.deletedAt).map((p) => p.id),
    countedVotes,
  );
  for (const r of rows) {
    summary.addRow({
      team: label(r.productId),
      product: byId.get(r.productId)?.name ?? '',
      online: r.online,
      paper: r.paper,
      replaced: r.paperReplacedOnline,
      total: r.total,
    });
  }
  summary.addRow({
    team: 'Tổng cộng',
    online: rows.reduce((t, r) => t + r.online, 0),
    paper: rows.reduce((t, r) => t + r.paper, 0),
    replaced: rows.reduce((t, r) => t + r.paperReplacedOnline, 0),
    total: rows.reduce((t, r) => t + r.total, 0),
  }).font = { bold: true };
  styleHeader(summary);
  const note = summary.addRow([]);
  note.getCell(1).value = `Xuất lúc ${formatDateTime(new Date())}. Tổng hợp lệ cùng cách đếm với bảng xếp hạng.`;
  note.getCell(1).font = { italic: true, color: { argb: 'FF666666' } };

  return Buffer.from(await wb.xlsx.writeBuffer());
}
