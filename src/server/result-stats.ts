import 'server-only';
import type { Prisma } from '@prisma/client';
import { DEFAULT_RESULT_STATS, parseResultStats, type ResultStatConfig } from '@/domain/result-stats';
import { cached, invalidate } from './cache';
import { prisma } from './db';

/** Các ô số trên trang /ket-qua, lưu ở `settings` key `resultStats` (chưa lưu = 4 ô mặc định). */
export const RESULT_STATS_KEY = 'resultStats';

const cacheKey = (contestId: string) => `c:resultStats:${contestId}`;

export async function getResultStatsConfig(contestId: string): Promise<ResultStatConfig[]> {
  return cached(cacheKey(contestId), 30_000, async () => {
    const row = await prisma.setting.findUnique({
      where: { contestId_key: { contestId, key: RESULT_STATS_KEY } },
    });
    if (!row || row.deletedAt) return [...DEFAULT_RESULT_STATS];
    const parsed = parseResultStats(row.value);
    return parsed.ok ? parsed.stats : [...DEFAULT_RESULT_STATS];
  });
}

export async function saveResultStatsConfig(contestId: string, stats: ResultStatConfig[]) {
  const value = stats as unknown as Prisma.InputJsonValue;
  await prisma.setting.upsert({
    where: { contestId_key: { contestId, key: RESULT_STATS_KEY } },
    create: { contestId, key: RESULT_STATS_KEY, value },
    update: { value, deletedAt: null },
  });
  invalidate(cacheKey(contestId));
  invalidate('r:');
}
