import 'server-only';
import { randomInt } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  applyLuckyVisibility,
  FLIP_SPEED_DEFAULT,
  FLIP_SPEED_MAX,
  FLIP_SPEED_MIN,
  formatLuckySerial,
  NUMBER_SCALE_DEFAULT,
  NUMBER_SCALE_MAX,
  NUMBER_SCALE_MIN,
  numberLuckyDraws,
  numberScaleFactor,
  reelCount,
  type LuckyFieldVisibility,
  SPIN_SECONDS_DEFAULT,
  SPIN_SECONDS_MAX,
  SPIN_SECONDS_MIN,
} from '@/domain/lucky-draw';
import { fileUrl } from '@/lib/media';
import { UserError } from '../action';
import { audit } from '../audit';
import { cached, invalidate } from '../cache';
import { prisma } from '../db';

export const LUCKY_DRAW_SETTINGS_KEY = 'luckyDraw';
/** Thư mục lưu nhạc hồi hộp / chúc mừng của trang quay số. */
export const LUCKY_SOUND_DIR = 'lucky-draw';
const soundKey = z
  .string()
  .regex(/^lucky-draw\/[0-9a-f-]{36}\.(mp3|m4a|ogg)$/, 'Tệp nhạc không hợp lệ')
  .or(z.literal(''));

export const luckyDrawSettingsSchema = z.object({
  title: z.string().trim().max(120).default('Quay Số May Mắn'),
  spinSeconds: z.number().int().min(SPIN_SECONDS_MIN).max(SPIN_SECONDS_MAX).default(SPIN_SECONDS_DEFAULT),
  flipSpeed: z.number().int().min(FLIP_SPEED_MIN).max(FLIP_SPEED_MAX).default(FLIP_SPEED_DEFAULT),
  /** Âm lượng 0–100 (%). */
  volume: z.number().int().min(0).max(100).default(80),
  fireworks: z.boolean().default(true),
  /** Cỡ số may mắn trên trang chủ + /ket-qua (%). */
  numberScale: z.number().int().min(NUMBER_SCALE_MIN).max(NUMBER_SCALE_MAX).default(NUMBER_SCALE_DEFAULT),
  /** Hiện giải thưởng / chủ nhân / trạng thái nhận giải kèm số trúng (trang chủ + /ket-qua). */
  showPrize: z.boolean().default(true),
  showWinner: z.boolean().default(true),
  showStatus: z.boolean().default(true),
  /** Hiện mục "Kết quả quay số may mắn" trên trang /ket-qua (mặc định tắt: BTC chủ động công bố). */
  showOnResults: z.boolean().default(false),
  /** Hiện khung kết quả quay số trên trang chủ (mặc định tắt). */
  showOnHome: z.boolean().default(false),
  /** Chế độ quay thử: lượt quay được đánh dấu thử, tắt chế độ thì xóa hết (setLuckyTestMode). */
  testMode: z.boolean().default(false),
  suspenseKey: soundKey.default(''),
  celebrateKey: soundKey.default(''),
});

export type LuckyDrawSettings = z.infer<typeof luckyDrawSettingsSchema>;
export type LuckySoundKind = 'suspense' | 'celebrate';
/** Nơi hiện kết quả quay số công khai, mỗi nơi bật/tắt riêng. */
export type LuckyResultsPlace = 'home' | 'results';
export const LUCKY_RESULTS_PLACES = ['home', 'results'] as const;

/** Cài đặt gửi xuống trình duyệt (đường dẫn nhạc thay cho khóa lưu trữ). */
export interface PublicLuckySettings {
  title: string;
  spinSeconds: number;
  flipSpeed: number;
  volume: number;
  fireworks: boolean;
  testMode: boolean;
  suspenseUrl: string | null;
  celebrateUrl: string | null;
}

export interface LuckyDrawEntry {
  id: string;
  serial: number;
  at: string;
  /** Lượt quay thử (chế độ quay thử). */
  isTest: boolean;
  /** Số thứ tự, đếm riêng lượt thật / lượt thử. */
  ordinal: number;
}

export interface LuckyDrawState {
  draws: LuckyDrawEntry[];
  /** Số phiếu còn có thể trúng. */
  remaining: number;
  /** Seri lớn nhất của cuộc thi (quyết định số ô số trên màn hình). */
  maxSerial: number;
  settings: PublicLuckySettings;
}

/** Phiếu được tham gia quay: mọi phiếu đã in của cuộc thi, trừ phiếu vô hiệu/đã xóa và phiếu đã trúng. */
function eligibleWhere(contestId: string): Prisma.VoteTokenWhereInput {
  return { contestId, deletedAt: null, status: { not: 'REVOKED' }, luckyDraw: { is: null } };
}

export async function getLuckyDrawSettings(contestId: string): Promise<LuckyDrawSettings> {
  return cached(`c:luckydraw-settings:${contestId}`, 30_000, async () => {
    const row = await prisma.setting.findUnique({
      where: { contestId_key: { contestId, key: LUCKY_DRAW_SETTINGS_KEY } },
    });
    const parsed = luckyDrawSettingsSchema.safeParse(row?.value ?? {});
    return parsed.success ? parsed.data : luckyDrawSettingsSchema.parse({});
  });
}

export function toPublicSettings(s: LuckyDrawSettings): PublicLuckySettings {
  return {
    title: s.title || 'Quay Số May Mắn',
    spinSeconds: s.spinSeconds,
    flipSpeed: s.flipSpeed,
    volume: s.volume,
    fireworks: s.fireworks,
    testMode: s.testMode,
    suspenseUrl: s.suspenseKey ? fileUrl(s.suspenseKey) : null,
    celebrateUrl: s.celebrateKey ? fileUrl(s.celebrateKey) : null,
  };
}

export async function saveLuckyDrawSettings(contestId: string, next: LuckyDrawSettings) {
  const value = luckyDrawSettingsSchema.parse(next) as Prisma.InputJsonValue;
  await prisma.setting.upsert({
    where: { contestId_key: { contestId, key: LUCKY_DRAW_SETTINGS_KEY } },
    create: { contestId, key: LUCKY_DRAW_SETTINGS_KEY, value },
    update: { value, deletedAt: null },
  });
  invalidate(`c:luckydraw-settings:${contestId}`);
  invalidate(`r:luckydraw:${contestId}`);
  invalidate(`r:luckyresults:${contestId}`);
}

/** Trạng thái công khai cho trang /quay-so (polling vài giây một lần → cache ngắn). */
export async function getLuckyDrawState(contestId: string): Promise<LuckyDrawState> {
  return cached(`r:luckydraw:${contestId}`, 2_000, async () => {
    const [rows, remaining, max, settings] = await Promise.all([
      prisma.luckyDraw.findMany({
        where: { contestId },
        orderBy: { createdAt: 'asc' },
        select: { id: true, serial: true, createdAt: true, isTest: true },
      }),
      prisma.voteToken.count({ where: eligibleWhere(contestId) }),
      prisma.voteToken.aggregate({ where: { contestId, deletedAt: null }, _max: { serial: true } }),
      getLuckyDrawSettings(contestId),
    ]);
    return {
      draws: numberLuckyDraws(rows)
        .map((r) => ({ id: r.id, serial: r.serial, at: r.createdAt.toISOString(), isTest: r.isTest, ordinal: r.ordinal }))
        .reverse(),
      remaining,
      maxSerial: max._max.serial ?? 0,
      settings: toPublicSettings(settings),
    };
  });
}

/**
 * Bốc một số may mắn: chọn ngẫu nhiên đều (CSPRNG) trong các phiếu còn được quay rồi ghi lại.
 * UNIQUE(token_id) + UNIQUE(contest_id, serial) chặn trúng trùng khi 2 người bấm cùng lúc → thử lại.
 */
export async function drawLuckyNumber(contestId: string, userId: string): Promise<LuckyDrawEntry> {
  const { testMode: isTest } = await getLuckyDrawSettings(contestId);
  for (let attempt = 0; attempt < 5; attempt++) {
    const where = eligibleWhere(contestId);
    const count = await prisma.voteToken.count({ where });
    if (count === 0) throw new UserError('Đã quay hết tất cả các số, không còn phiếu nào để quay.');
    const token = await prisma.voteToken.findFirst({
      where,
      orderBy: { serial: 'asc' },
      skip: randomInt(count),
      select: { id: true, serial: true },
    });
    if (!token) continue; // số phiếu vừa thay đổi giữa 2 truy vấn → bốc lại
    try {
      const row = await prisma.luckyDraw.create({
        data: { contestId, tokenId: token.id, serial: token.serial, drawnById: userId, isTest },
      });
      const ordinal = await prisma.luckyDraw.count({ where: { contestId, isTest, createdAt: { lte: row.createdAt } } });
      await audit({
        userId,
        action: 'luckydraw.draw',
        entityType: 'LuckyDraw',
        entityId: row.id,
        after: { serial: row.serial, poolSize: count, isTest },
      });
      invalidate(`r:luckydraw:${contestId}`);
      invalidate(`r:luckyresults:${contestId}`);
      return { id: row.id, serial: row.serial, at: row.createdAt.toISOString(), isTest, ordinal };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') continue;
      throw error;
    }
  }
  throw new UserError('Đang có người khác quay cùng lúc, vui lòng bấm quay lại.');
}

/** Xóa toàn bộ kết quả quay của cuộc thi (quay lại từ đầu); danh sách cũ lưu ở nhật ký. */
export async function resetLuckyDraws(contestId: string, userId: string, reason: string): Promise<number> {
  const rows = await prisma.luckyDraw.findMany({
    where: { contestId },
    orderBy: { createdAt: 'asc' },
    include: { drawnBy: { select: { name: true } } },
  });
  if (rows.length === 0) throw new UserError('Chưa có kết quả quay nào để xóa.');
  await prisma.luckyDraw.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
  await audit({
    userId,
    action: 'luckydraw.reset',
    entityType: 'LuckyDraw',
    before: {
      reason,
      draws: rows.map((r) => ({
        serial: r.serial,
        at: r.createdAt.toISOString(),
        by: r.drawnBy.name,
        isTest: r.isTest,
        prizeName: r.prizeName,
        winnerName: r.winnerName,
        claimedAt: r.claimedAt?.toISOString() ?? null,
      })),
    },
    after: { count: 0 },
  });
  invalidate(`r:luckydraw:${contestId}`);
  invalidate(`r:luckyresults:${contestId}`);
  return rows.length;
}

/**
 * Bật / tắt chế độ quay thử. Tắt thì xóa hẳn mọi lượt quay thử (cùng một transaction với việc đổi
 * cài đặt) → các số đó trở lại lồng quay; danh sách bị xóa lưu ở nhật ký. Lượt quay thật giữ nguyên.
 */
export async function setLuckyTestMode(contestId: string, userId: string, on: boolean): Promise<number> {
  const before = await getLuckyDrawSettings(contestId);
  const next = luckyDrawSettingsSchema.parse({ ...before, testMode: on });
  const value = next as Prisma.InputJsonValue;
  const removed = await prisma.$transaction(async (tx) => {
    await tx.setting.upsert({
      where: { contestId_key: { contestId, key: LUCKY_DRAW_SETTINGS_KEY } },
      create: { contestId, key: LUCKY_DRAW_SETTINGS_KEY, value },
      update: { value, deletedAt: null },
    });
    if (on) return [];
    const rows = await tx.luckyDraw.findMany({ where: { contestId, isTest: true }, orderBy: { createdAt: 'asc' } });
    if (rows.length) await tx.luckyDraw.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
    return rows;
  });
  invalidate(`c:luckydraw-settings:${contestId}`);
  invalidate(`r:luckydraw:${contestId}`);
  invalidate(`r:luckyresults:${contestId}`);
  await audit({
    userId,
    action: on ? 'luckydraw.test.on' : 'luckydraw.test.off',
    entityType: 'LuckyDraw',
    before: { testMode: before.testMode, ...(on ? {} : { removed: removed.map((r) => ({ serial: r.serial, at: r.createdAt.toISOString() })) }) },
    after: { testMode: on },
  });
  return removed.length;
}

/**
 * Xóa một kết quả quay → số đó trở lại lồng quay; bản ghi đầy đủ lưu ở nhật ký `luckydraw.delete`.
 * `kind` phải khớp loại lượt quay: lượt thật (Super Admin + mật khẩu, kiểm tra ở action) / lượt thử (admin).
 */
export async function deleteLuckyDraw(
  contestId: string,
  userId: string,
  id: string,
  kind: 'real' | 'test',
  reason: string | null,
): Promise<number> {
  const row = await prisma.luckyDraw.findFirst({
    where: { id, contestId },
    include: { drawnBy: { select: { name: true } } },
  });
  if (!row) throw new UserError('Không tìm thấy kết quả này (có thể đã bị xóa).');
  if (row.isTest !== (kind === 'test')) throw new UserError('Loại kết quả đã thay đổi, vui lòng tải lại trang.');
  const { count } = await prisma.luckyDraw.deleteMany({ where: { id: row.id } });
  if (count === 0) throw new UserError('Kết quả này vừa bị xóa.');
  await audit({
    userId,
    action: 'luckydraw.delete',
    entityType: 'LuckyDraw',
    entityId: row.id,
    before: {
      reason,
      serial: row.serial,
      at: row.createdAt.toISOString(),
      by: row.drawnBy.name,
      isTest: row.isTest,
      prizeName: row.prizeName,
      winnerName: row.winnerName,
      claimedAt: row.claimedAt?.toISOString() ?? null,
    },
  });
  invalidate(`r:luckydraw:${contestId}`);
  invalidate(`r:luckyresults:${contestId}`);
  return row.serial;
}

/** Danh sách đầy đủ cho trang admin (kèm người bấm quay), mới nhất trước. */
export async function listLuckyDrawsForAdmin(contestId: string) {
  const rows = await prisma.luckyDraw.findMany({
    where: { contestId },
    orderBy: { createdAt: 'asc' },
    include: { drawnBy: { select: { name: true } } },
  });
  return numberLuckyDraws(rows).reverse();
}

export const luckyWinnerSchema = z.object({
  id: z.string().min(1),
  prizeName: z.string().trim().max(120, 'Tên giải thưởng tối đa 120 ký tự'),
  winnerName: z.string().trim().max(120, 'Tên chủ nhân tối đa 120 ký tự'),
  claimed: z.boolean(),
});

/** Admin nhập tên giải, chủ nhân, trạng thái nhận giải cho một số đã trúng. */
export async function updateLuckyWinner(contestId: string, userId: string, input: z.infer<typeof luckyWinnerSchema>) {
  const data = luckyWinnerSchema.parse(input);
  const row = await prisma.luckyDraw.findFirst({ where: { id: data.id, contestId } });
  if (!row) throw new UserError('Không tìm thấy số trúng này (có thể kết quả đã bị xóa).');
  if (row.isTest) throw new UserError('Đây là lượt quay thử, không nhập thông tin giải.');
  const updated = await prisma.luckyDraw.update({
    where: { id: row.id },
    data: {
      prizeName: data.prizeName || null,
      winnerName: data.winnerName || null,
      // Giữ nguyên thời điểm nhận lần đầu khi lưu lại.
      claimedAt: data.claimed ? (row.claimedAt ?? new Date()) : null,
    },
  });
  await audit({ userId, action: 'luckydraw.winner', entityType: 'LuckyDraw', entityId: row.id, before: row, after: updated });
  invalidate(`r:luckyresults:${contestId}`);
  return updated;
}

export interface LuckyResultItem {
  id: string;
  ordinal: number;
  serial: string;
  prizeName: string | null;
  winnerName: string | null;
  claimed: boolean;
  /** Thời điểm quay (ISO). */
  at: string;
}

export interface LuckyResults {
  visible: boolean;
  items: LuckyResultItem[];
  /** Hệ số cỡ số may mắn (1 = cỡ gốc), từ cài đặt `numberScale`. */
  numberScale: number;
  /** Mục nào đang hiện; mục tắt thì dữ liệu đã bị bỏ ở server. */
  show: LuckyFieldVisibility;
}

/**
 * Kết quả quay số công khai cho /ket-qua; tắt hiển thị thì không trả dữ liệu. Thứ tự quay #1 → mới nhất.
 * Không bao giờ có lượt quay thử.
 */
export async function getPublicLuckyResults(contestId: string, place: LuckyResultsPlace): Promise<LuckyResults> {
  return cached(`r:luckyresults:${contestId}:${place}`, 5_000, async () => {
    const settings = await getLuckyDrawSettings(contestId);
    const on = place === 'home' ? settings.showOnHome : settings.showOnResults;
    const numberScale = numberScaleFactor(settings.numberScale);
    const show = { prize: settings.showPrize, winner: settings.showWinner, status: settings.showStatus };
    if (!on) return { visible: false, items: [], numberScale, show };
    const [rows, max] = await Promise.all([
      prisma.luckyDraw.findMany({
        where: { contestId, isTest: false },
        orderBy: { createdAt: 'asc' },
        select: { id: true, serial: true, prizeName: true, winnerName: true, claimedAt: true, createdAt: true },
      }),
      prisma.voteToken.aggregate({ where: { contestId, deletedAt: null }, _max: { serial: true } }),
    ]);
    const reels = reelCount(max._max.serial ?? 0);
    return {
      visible: true,
      numberScale,
      show,
      items: rows.map((r, i) => applyLuckyVisibility({
        id: r.id,
        ordinal: i + 1,
        serial: formatLuckySerial(r.serial, reels),
        prizeName: r.prizeName,
        winnerName: r.winnerName,
        claimed: r.claimedAt !== null,
        at: r.createdAt.toISOString(),
      }, show)),
    };
  });
}
