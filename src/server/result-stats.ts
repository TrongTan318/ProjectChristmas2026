import 'server-only';
import type { Prisma } from '@prisma/client';
import { DEFAULT_RESULT_STATS, DEFAULT_RESULTS_NOTE, parseResultStats, type ResultStatConfig } from '@/domain/result-stats';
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

/** Ghi chú dưới các ô số trên /ket-qua, `settings` key `resultsNote` ({ text }). Chuỗi rỗng = ẩn. */
export const RESULTS_NOTE_KEY = 'resultsNote';

const noteCacheKey = (contestId: string) => `c:resultsNote:${contestId}`;

export async function getResultsNote(contestId: string): Promise<string> {
  return cached(noteCacheKey(contestId), 30_000, async () => {
    const row = await prisma.setting.findUnique({
      where: { contestId_key: { contestId, key: RESULTS_NOTE_KEY } },
    });
    if (!row || row.deletedAt) return DEFAULT_RESULTS_NOTE;
    const v = row.value as { text?: unknown } | null;
    return typeof v?.text === 'string' ? v.text : DEFAULT_RESULTS_NOTE;
  });
}

export async function saveResultsNote(contestId: string, text: string) {
  const value = { text } as Prisma.InputJsonValue;
  await prisma.setting.upsert({
    where: { contestId_key: { contestId, key: RESULTS_NOTE_KEY } },
    create: { contestId, key: RESULTS_NOTE_KEY, value },
    update: { value, deletedAt: null },
  });
  invalidate(noteCacheKey(contestId));
}
