import 'server-only';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { GREETING_MODES, isGreetingActive, type GreetingMode } from '@/domain/greeting';
import { cached, invalidate } from './cache';
import type { Contest } from './contest';
import { prisma } from './db';

/** Cài đặt màn chào Giáng Sinh (lời chúc), lưu ở `settings` key `greeting`. */
export const GREETING_SETTINGS_KEY = 'greeting';

const isoOrEmpty = z
  .string()
  .refine((v) => v === '' || !Number.isNaN(Date.parse(v)), 'Thời gian không hợp lệ')
  .default('');

export const greetingSettingsSchema = z.object({
  mode: z.enum(GREETING_MODES as [GreetingMode, ...GreetingMode[]]).default('auto'),
  /** ISO UTC; rỗng = mặc định 0h 24/12 → hết 25/12 giờ Việt Nam. */
  startAt: isoOrEmpty,
  endAt: isoOrEmpty,
});

export type GreetingSettings = z.infer<typeof greetingSettingsSchema>;

const cacheKey = (contestId: string) => `c:greeting:${contestId}`;

export async function getGreetingSettings(contestId: string): Promise<GreetingSettings> {
  return cached(cacheKey(contestId), 30_000, async () => {
    const row = await prisma.setting.findUnique({
      where: { contestId_key: { contestId, key: GREETING_SETTINGS_KEY } },
    });
    const parsed = greetingSettingsSchema.safeParse(row?.value ?? {});
    return parsed.success ? parsed.data : greetingSettingsSchema.parse({});
  });
}

export function greetingWindowInput(s: GreetingSettings) {
  return {
    mode: s.mode,
    startAt: s.startAt ? new Date(s.startAt) : null,
    endAt: s.endAt ? new Date(s.endAt) : null,
  };
}

/** Màn chào có đang hiện cho khách không (giờ server). */
export async function isGreetingOn(contest: Contest, now = new Date()): Promise<boolean> {
  const s = await getGreetingSettings(contest.id);
  return isGreetingActive(greetingWindowInput(s), contest.year, now);
}

export async function saveGreetingSettings(contestId: string, next: GreetingSettings) {
  const value = greetingSettingsSchema.parse(next) as Prisma.InputJsonValue;
  await prisma.setting.upsert({
    where: { contestId_key: { contestId, key: GREETING_SETTINGS_KEY } },
    create: { contestId, key: GREETING_SETTINGS_KEY, value },
    update: { value, deletedAt: null },
  });
  invalidate(cacheKey(contestId));
}
