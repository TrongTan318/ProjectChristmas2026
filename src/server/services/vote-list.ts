import 'server-only';
import type { Prisma } from '@prisma/client';
import type { VoteFilters } from '@/lib/vote-report';
import { prisma } from '../db';

/** Nhiều phiếu từ cùng một IP: nghi vấn (Wi-Fi nhà thờ dùng chung IP nên chỉ để tham khảo). */
export const SUSPICIOUS_PER_IP = 15;

/** Các IP gửi từ SUSPICIOUS_PER_IP phiếu trở lên. */
export async function suspiciousIpHashes(contestId: string): Promise<string[]> {
  const groups = await prisma.vote.groupBy({
    by: ['ipHash'],
    where: { contestId, deletedAt: null, ipHash: { not: null } },
    _count: { _all: true },
    having: { ipHash: { _count: { gte: SUSPICIOUS_PER_IP } } },
  });
  return groups.map((g) => g.ipHash!);
}

/** Điều kiện lọc phiếu bầu dùng chung cho trang /admin/votes và Excel phiếu đã bầu. */
export function voteWhere(contestId: string, f: VoteFilters, suspiciousIps: string[]): Prisma.VoteWhereInput {
  return {
    contestId,
    deletedAt: null,
    token: f.serial !== undefined ? { serial: f.serial } : undefined,
    productId: f.productId,
    status: f.status,
    source: f.source,
    ipHash: f.suspicious ? { in: suspiciousIps } : undefined,
  };
}
