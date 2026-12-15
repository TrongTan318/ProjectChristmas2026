import 'server-only';
import { Prisma } from '@prisma/client';
import { canEditOwnPaperVote, decidePaperScan, extractTokenFromQr } from '@/domain/paper-vote';
import { formatSerial, hashToken } from '@/domain/token';
import { teamLabel } from '@/lib/format';
import { UserError } from '../action';
import { audit } from '../audit';
import { ForbiddenError } from '../auth';
import { invalidate } from '../cache';
import { prisma } from '../db';
import { env } from '../env';

/**
 * Phiếu giấy: phiếu QR bỏ thùng của từng lớp, admin quét để ghi lượt bầu cho lớp đó.
 * Ghi phiếu dùng đúng cơ chế của bình chọn online (một transaction: khóa token ACTIVE→USED với
 * count === 1 + tạo vote, UNIQUE(token_id)) nhưng không giới hạn giờ bình chọn và không chặn dò mã
 * theo IP (chỉ admin đã đăng nhập mới gọi được). Mã đã bầu online → phiếu giấy được ưu tiên
 * (`decidePaperScan`, `replaceOnlineVote`).
 */

const productSelect = {
  id: true,
  name: true,
  team: { select: { className: true, name: true } },
} satisfies Prisma.ProductSelect;

type ProductRow = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

export function productLabel(p: ProductRow): string {
  return p.team ? teamLabel(p.team) : p.name;
}

/** Các lớp nhận phiếu giấy (sản phẩm đã đăng của cuộc thi), kèm số phiếu giấy hợp lệ đã ghi. */
export async function listPaperTargets(contestId: string) {
  const [products, counts] = await Promise.all([
    prisma.product.findMany({
      where: { contestId, status: 'PUBLISHED', deletedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: productSelect,
    }),
    prisma.vote.groupBy({
      by: ['productId'],
      where: { contestId, deletedAt: null, status: 'VALID', source: 'PAPER' },
      _count: { _all: true },
    }),
  ]);
  const byProduct = new Map(counts.map((c) => [c.productId, c._count._all]));
  return products.map((p) => ({ id: p.id, label: productLabel(p), paperCount: byProduct.get(p.id) ?? 0 }));
}

async function requireTarget(contestId: string, productId: string): Promise<ProductRow> {
  const product = await prisma.product.findFirst({
    where: { id: productId, contestId, status: 'PUBLISHED', deletedAt: null },
    select: productSelect,
  });
  if (!product) throw new UserError('Lớp đã chọn không còn nhận phiếu, vui lòng tải lại trang.');
  return product;
}

export interface ScannedVote {
  voteId: string;
  serial: string;
  productId: string;
  productLabel: string;
  source: 'ONLINE' | 'PAPER';
  at: string;
  /** Người đang quét tự xóa / chuyển lớp được (phiếu giấy của mình, trong 30 phút). */
  ownEditable: boolean;
  /** Phiếu giấy này đã thay lượt bầu online cũ của lớp nào (xóa phiếu giấy → trả lại lượt online). */
  replacedOnlineLabel: string | null;
}

export type PaperScanResult =
  | ({ kind: 'recorded' } & ScannedVote)
  /** Mã đã bầu online → phiếu giấy được ưu tiên (`sameClass`: online cũng cho lớp này). */
  | ({ kind: 'replaced'; sameClass: boolean; onlineAt: string } & ScannedVote)
  /** Phiếu giấy đã ghi cho đúng lớp đang chọn: không ghi lại. */
  | ({ kind: 'same' } & ScannedVote)
  /** Phiếu giấy đã ghi cho lớp khác: không tự đổi. */
  | ({ kind: 'other' } & ScannedVote)
  | { kind: 'invalidated'; serial: string; productLabel: string }
  | { kind: 'revoked'; serial: string }
  | { kind: 'not_found' }
  | { kind: 'bad_qr' };

type VoteForScan = {
  id: string;
  productId: string;
  source: 'ONLINE' | 'PAPER';
  recordedById: string | null;
  createdAt: Date;
  product: ProductRow;
};

function toScanned(vote: VoteForScan, serial: number, userId: string, replacedOnlineLabel: string | null = null): ScannedVote {
  return {
    voteId: vote.id,
    serial: formatSerial(serial),
    productId: vote.productId,
    productLabel: productLabel(vote.product),
    source: vote.source,
    at: vote.createdAt.toISOString(),
    ownEditable: canEditOwnPaperVote(vote, userId),
    replacedOnlineLabel,
  };
}

/** Nhãn lớp theo id (kể cả sản phẩm đã ẩn / xóa mềm), cho lượt online cũ đã bị thay. */
async function labelsFor(ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (unique.length === 0) return new Map();
  const rows = await prisma.product.findMany({ where: { id: { in: unique } }, select: productSelect });
  return new Map(rows.map((p) => [p.id, productLabel(p)]));
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** Quét một phiếu (nội dung QR hoặc mã nhập tay) cho lớp đang chọn. */
export async function recordPaperVote(contestId: string, userId: string, productId: string, text: string): Promise<PaperScanResult> {
  const code = extractTokenFromQr(text);
  if (!code) return { kind: 'bad_qr' };
  const target = await requireTarget(contestId, productId);

  const token = await prisma.voteToken.findUnique({
    where: { tokenHash: hashToken(code, env().TOKEN_SECRET) },
    include: { vote: { include: { product: { select: productSelect } } } },
  });
  if (!token || token.deletedAt || token.contestId !== contestId) return { kind: 'not_found' };

  const decision = decidePaperScan({ tokenStatus: token.status, vote: token.vote }, target.id);
  const v = token.vote;
  switch (decision) {
    case 'revoked':
      return { kind: 'revoked', serial: formatSerial(token.serial) };
    case 'inconsistent':
      throw new UserError('Phiếu đang ở trạng thái lạ, vui lòng kiểm tra ở trang Phiếu bầu.');
    case 'invalidated':
      return { kind: 'invalidated', serial: formatSerial(token.serial), productLabel: productLabel(v!.product) };
    case 'same':
    case 'other': {
      const labels = await labelsFor([v!.replacedOnlineProductId]);
      const scanned = toScanned(v!, token.serial, userId, labels.get(v!.replacedOnlineProductId ?? '') ?? null);
      return { kind: decision, ...scanned };
    }
    case 'override_same':
    case 'override_other':
      return replaceOnlineVote(contestId, userId, token.serial, v!, target);
    case 'record':
      break;
  }

  try {
    const vote = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const locked = await tx.voteToken.updateMany({
        where: { id: token.id, status: 'ACTIVE', deletedAt: null },
        data: { status: 'USED', usedAt: now },
      });
      if (locked.count !== 1) throw new UserError('Phiếu này vừa được ghi ở máy khác, quét lại để xem.');
      return tx.vote.create({
        data: {
          contestId,
          tokenId: token.id,
          productId: target.id,
          zoneId: token.zoneId,
          source: 'PAPER',
          recordedById: userId,
          createdAt: now,
        },
        include: { product: { select: productSelect } },
      });
    });
    await audit({
      userId,
      action: 'vote.paper',
      entityType: 'Vote',
      entityId: vote.id,
      after: { serial: token.serial, productId: target.id, product: productLabel(target) },
    });
    invalidate('r:');
    return { kind: 'recorded', ...toScanned(vote, token.serial, userId) };
  } catch (error) {
    if (isUniqueViolation(error)) throw new UserError('Phiếu này vừa được ghi ở máy khác, quét lại để xem.');
    throw error;
  }
}

/**
 * Mã đã bầu online → phiếu giấy bỏ thùng được ưu tiên: lượt bầu (vẫn 1 lượt / phiếu, UNIQUE(token_id))
 * chuyển sang lớp đang quét, thành phiếu giấy; lưu lớp + thời điểm online cũ để xóa phiếu giấy thì
 * trả lại được. Chỉ cập nhật khi lượt online đó vẫn hợp lệ và chưa đổi (count === 1).
 */
async function replaceOnlineVote(
  contestId: string,
  userId: string,
  serial: number,
  online: VoteForScan,
  target: ProductRow,
): Promise<PaperScanResult> {
  const now = new Date();
  const replaced = await prisma.vote.updateMany({
    where: { id: online.id, contestId, productId: online.productId, source: 'ONLINE', status: 'VALID', deletedAt: null },
    data: {
      productId: target.id,
      source: 'PAPER',
      recordedById: userId,
      replacedOnlineProductId: online.productId,
      replacedOnlineAt: online.createdAt,
      createdAt: now,
    },
  });
  if (replaced.count !== 1) throw new UserError('Phiếu này vừa thay đổi ở máy khác, quét lại để xem.');
  const sameClass = online.productId === target.id;
  const fromLabel = productLabel(online.product);
  await audit({
    userId,
    action: 'vote.paper.override',
    entityType: 'Vote',
    entityId: online.id,
    before: { serial, source: 'ONLINE', productId: online.productId, product: fromLabel, votedAt: online.createdAt.toISOString() },
    after: { serial, source: 'PAPER', productId: target.id, product: productLabel(target) },
  });
  invalidate('r:');
  const vote = { ...online, productId: target.id, product: target, source: 'PAPER' as const, recordedById: userId, createdAt: now };
  return { kind: 'replaced', sameClass, onlineAt: online.createdAt.toISOString(), ...toScanned(vote, serial, userId, fromLabel) };
}

/**
 * `elevated` = đã kiểm tra Super Admin + mật khẩu + lý do ở action. Không elevated thì chỉ sửa được
 * phiếu giấy của chính mình trong 30 phút (canEditOwnPaperVote).
 */
async function loadEditable(contestId: string, userId: string, voteId: string, elevated: boolean) {
  const vote = await prisma.vote.findFirst({
    where: { id: voteId, contestId, deletedAt: null },
    include: { token: { select: { id: true, serial: true, status: true } }, product: { select: productSelect } },
  });
  if (!vote) throw new UserError('Không tìm thấy lượt bầu này (có thể đã bị xóa).');
  if (vote.status === 'INVALIDATED') throw new UserError('Phiếu đã bị hủy, không sửa được.');
  if (!elevated && !canEditOwnPaperVote(vote, userId)) {
    throw new ForbiddenError('Chỉ tự sửa được phiếu giấy do bạn quét trong 30 phút. Trường hợp khác cần Super Admin + mật khẩu.');
  }
  return vote;
}

/**
 * Xóa phiếu giấy. Phiếu giấy đã thay lượt online → trả lại lượt online cũ (phiếu vẫn đã dùng).
 * Còn lại: xóa lượt bầu và trả phiếu về chưa dùng (USED → ACTIVE), cùng một transaction.
 */
export async function removeVote(
  contestId: string,
  userId: string,
  voteId: string,
  opts: { elevated: boolean; reason: string | null },
): Promise<{ serial: string; productLabel: string; restoredOnline: string | null }> {
  const vote = await loadEditable(contestId, userId, voteId, opts.elevated);

  if (vote.source === 'PAPER' && vote.replacedOnlineProductId && vote.replacedOnlineAt) {
    const restored = await prisma.vote.updateMany({
      where: { id: vote.id, productId: vote.productId, source: 'PAPER', status: 'VALID', deletedAt: null },
      data: {
        productId: vote.replacedOnlineProductId,
        source: 'ONLINE',
        recordedById: null,
        createdAt: vote.replacedOnlineAt,
        replacedOnlineProductId: null,
        replacedOnlineAt: null,
      },
    });
    if (restored.count !== 1) throw new UserError('Lượt bầu vừa bị thay đổi ở máy khác, vui lòng tải lại.');
    const onlineLabel = (await labelsFor([vote.replacedOnlineProductId])).get(vote.replacedOnlineProductId) ?? '(lớp đã xóa)';
    await audit({
      userId,
      action: 'vote.paper.delete',
      entityType: 'Vote',
      entityId: vote.id,
      before: { ...vote, reason: opts.reason },
      after: { serial: vote.token.serial, source: 'ONLINE', productId: vote.replacedOnlineProductId, product: onlineLabel, restoredOnline: true },
    });
    invalidate('r:');
    return { serial: formatSerial(vote.token.serial), productLabel: productLabel(vote.product), restoredOnline: onlineLabel };
  }

  await prisma.$transaction(async (tx) => {
    const reopened = await tx.voteToken.updateMany({
      where: { id: vote.tokenId, status: 'USED' },
      data: { status: 'ACTIVE', usedAt: null },
    });
    if (reopened.count !== 1) throw new UserError('Phiếu không ở trạng thái đã dùng (có thể đã bị vô hiệu), không xóa được.');
    const removed = await tx.vote.deleteMany({ where: { id: vote.id, productId: vote.productId, status: 'VALID' } });
    if (removed.count !== 1) throw new UserError('Lượt bầu vừa bị thay đổi ở máy khác, vui lòng tải lại.');
  });
  await audit({
    userId,
    action: vote.source === 'PAPER' ? 'vote.paper.delete' : 'vote.reset',
    entityType: 'Vote',
    entityId: vote.id,
    before: { ...vote, reason: opts.reason },
    after: { tokenId: vote.tokenId, serial: vote.token.serial, tokenStatus: 'ACTIVE' },
  });
  invalidate('r:');
  return { serial: formatSerial(vote.token.serial), productLabel: productLabel(vote.product), restoredOnline: null };
}

/** Chuyển lượt bầu sang lớp khác (phiếu vẫn đã dùng). */
export async function moveVote(
  contestId: string,
  userId: string,
  voteId: string,
  productId: string,
  opts: { elevated: boolean; reason: string | null },
) {
  const vote = await loadEditable(contestId, userId, voteId, opts.elevated);
  const target = await requireTarget(contestId, productId);
  if (target.id === vote.productId) throw new UserError('Phiếu đã được ghi cho lớp này rồi.');
  const moved = await prisma.vote.updateMany({
    where: { id: vote.id, productId: vote.productId, status: 'VALID', deletedAt: null },
    data: { productId: target.id },
  });
  if (moved.count !== 1) throw new UserError('Lượt bầu vừa bị thay đổi ở máy khác, vui lòng tải lại.');
  await audit({
    userId,
    action: 'vote.move',
    entityType: 'Vote',
    entityId: vote.id,
    before: { serial: vote.token.serial, source: vote.source, productId: vote.productId, product: productLabel(vote.product), reason: opts.reason },
    after: { productId: target.id, product: productLabel(target) },
  });
  invalidate('r:');
  return { serial: formatSerial(vote.token.serial), from: productLabel(vote.product), to: productLabel(target) };
}

/** Phiếu giấy người này vừa quét (mới nhất trước) cho danh sách trên trang quét. */
export async function listMyRecentPaperVotes(contestId: string, userId: string, take = 30): Promise<ScannedVote[]> {
  const rows = await prisma.vote.findMany({
    where: { contestId, deletedAt: null, status: 'VALID', source: 'PAPER', recordedById: userId },
    orderBy: { createdAt: 'desc' },
    take,
    include: { token: { select: { serial: true } }, product: { select: productSelect } },
  });
  const labels = await labelsFor(rows.map((v) => v.replacedOnlineProductId));
  return rows.map((v) => toScanned(v, v.token.serial, userId, labels.get(v.replacedOnlineProductId ?? '') ?? null));
}
