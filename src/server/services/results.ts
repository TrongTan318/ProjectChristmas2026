import 'server-only';
import { resolveResultStats, type ResultStat } from '@/domain/result-stats';
import { rank, tokenTotals } from '@/domain/voting';
import { prisma } from '../db';
import { cached } from '../cache';
import { getResultStatsConfig } from '../result-stats';

export interface RankingRow {
  rank: number;
  productId: string;
  slug: string;
  name: string;
  teamName: string;
  className: string;
  coverKey: string | null;
  votes: number;
  /** Lượt xem — chỉ để sắp thứ tự khi bằng phiếu (vẫn đồng hạng). */
  views: number;
  percent: number;
}

export interface Results {
  /** Phiếu vô hiệu coi như không tồn tại: không vào tổng, lượt bầu gắn với chúng không được đếm. */
  totals: { issued: number; used: number; remaining: number; validVotes: number; invalidVotes: number };
  /** Các ô số trên /ket-qua theo cài đặt admin (/admin/ket-qua) — có thể là số tự nhập. */
  stats: ResultStat[];
  ranking: RankingRow[];
  updatedAt: string;
}

async function computeResults(contestId: string): Promise<Results> {
  const [tokenGroups, voteGroups, products, statsConfig] = await Promise.all([
    prisma.voteToken.groupBy({ by: ['status'], where: { contestId, deletedAt: null }, _count: { _all: true } }),
    prisma.vote.groupBy({
      by: ['productId', 'status'],
      where: { contestId, deletedAt: null, token: { status: { not: 'REVOKED' } } },
      _count: { _all: true },
    }),
    prisma.product.findMany({
      where: { contestId, status: 'PUBLISHED', deletedAt: null },
      // Cùng thứ tự với listProducts: bằng cả phiếu lẫn lượt xem thì thứ tự ổn định, khớp mục bình chọn nhiều nhất.
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        slug: true,
        name: true,
        viewCount: true,
        team: { select: { name: true, className: true } },
        images: {
          where: { deletedAt: null },
          orderBy: [{ isCover: 'desc' }, { stage: { sort: 'desc', nulls: 'first' } }, { sortOrder: 'asc' }],
          take: 1,
          select: { key: true },
        },
      },
    }),
    getResultStatsConfig(contestId),
  ]);

  const validByProduct = new Map<string, number>();
  let validVotes = 0;
  let invalidVotes = 0;
  for (const g of voteGroups) {
    if (g.status === 'VALID') {
      validByProduct.set(g.productId, g._count._all);
      validVotes += g._count._all;
    } else invalidVotes += g._count._all;
  }

  const ranking = rank(
    products.map((p) => ({
      productId: p.id,
      slug: p.slug,
      name: p.name,
      teamName: p.team?.name ?? '',
      className: p.team?.className ?? '',
      coverKey: p.images[0]?.key ?? null,
      votes: validByProduct.get(p.id) ?? 0,
      views: p.viewCount,
    })),
  );

  const counts = Object.fromEntries(tokenGroups.map((g) => [g.status, g._count._all]));
  const totals = { ...tokenTotals(counts), validVotes, invalidVotes };
  return {
    totals,
    stats: resolveResultStats(statsConfig, totals),
    ranking,
    updatedAt: new Date().toISOString(),
  };
}

/** Cache 5 giây: hàng nghìn client polling chỉ tạo khoảng 1 truy vấn mỗi 5 giây. */
export function getResults(contestId: string): Promise<Results> {
  return cached(`r:${contestId}`, 5_000, () => computeResults(contestId));
}

// created_at là `timestamp` (không múi giờ) chứa giờ UTC: phải gắn UTC trước rồi mới đổi sang giờ VN.
export async function getVotesByDay(contestId: string) {
  const rows = await prisma.$queryRaw<{ day: Date; votes: bigint }[]>`
    SELECT date_trunc('day', (v.created_at AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Ho_Chi_Minh') AS day, count(*)::bigint AS votes
    FROM votes v
    WHERE v.contest_id = ${contestId} AND v.status = 'VALID' AND v.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM vote_tokens t WHERE t.id = v.token_id AND t.status = 'REVOKED')
    GROUP BY 1 ORDER BY 1`;
  return rows.map((r) => ({ day: r.day.toISOString().slice(0, 10), votes: Number(r.votes) }));
}

export async function getVotesByHour(contestId: string) {
  const rows = await prisma.$queryRaw<{ hour: number; votes: bigint }[]>`
    SELECT extract(hour FROM (v.created_at AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Ho_Chi_Minh')::int AS hour, count(*)::bigint AS votes
    FROM votes v
    WHERE v.contest_id = ${contestId} AND v.status = 'VALID' AND v.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM vote_tokens t WHERE t.id = v.token_id AND t.status = 'REVOKED')
    GROUP BY 1 ORDER BY 1`;
  return rows.map((r) => ({ hour: r.hour, votes: Number(r.votes) }));
}
