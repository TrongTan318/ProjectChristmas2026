import { NextResponse, type NextRequest } from 'next/server';
import { parseVoteFilters } from '@/lib/vote-report';
import { audit } from '@/server/audit';
import { getCurrentAdmin } from '@/server/auth';
import { requireActiveContest } from '@/server/contest';
import { buildVotesWorkbook } from '@/server/reports/excel';

/** Excel phiếu đã bầu theo bộ lọc của /admin/votes (`product`, `status`, `source`, `serial`, `suspicious`). */
export async function GET(request: NextRequest) {
  // getCurrentAdmin không nhận tài khoản lớp.
  const user = await getCurrentAdmin();
  if (!user) return NextResponse.json({ error: 'Phiên đăng nhập đã hết hạn.' }, { status: 401 });

  const sp = request.nextUrl.searchParams;
  const filters = parseVoteFilters({
    product: sp.get('product') ?? undefined,
    status: sp.get('status') ?? undefined,
    source: sp.get('source') ?? undefined,
    serial: sp.get('serial') ?? undefined,
    suspicious: sp.get('suspicious') ?? undefined,
  });
  const contest = await requireActiveContest();
  const file = await buildVotesWorkbook(contest, filters);
  await audit({ userId: user.id, action: 'report.votes.excel', entityType: 'Contest', entityId: contest.id, after: { ...filters } });

  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const kind = filters.source === 'PAPER' ? '-truc-tiep' : filters.source === 'ONLINE' ? '-online' : '';
  return new NextResponse(new Uint8Array(file), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="phieu-da-bau${kind}-${stamp}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  });
}
