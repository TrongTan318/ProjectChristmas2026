import { NextResponse } from 'next/server';
import { audit } from '@/server/audit';
import { getCurrentAdmin } from '@/server/auth';
import { requireActiveContest } from '@/server/contest';
import { buildAllTicketsWorkbook } from '@/server/reports/excel';

/** Excel toàn bộ phiếu đã in, kèm bầu online / quét ở admin / lớp được tính (nút ở /admin/quet-phieu). */
export async function GET() {
  // getCurrentAdmin không nhận tài khoản lớp.
  const user = await getCurrentAdmin();
  if (!user) return NextResponse.json({ error: 'Phiên đăng nhập đã hết hạn.' }, { status: 401 });

  const contest = await requireActiveContest();
  const file = await buildAllTicketsWorkbook(contest);
  await audit({ userId: user.id, action: 'report.tickets.full', entityType: 'Contest', entityId: contest.id });

  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  return new NextResponse(new Uint8Array(file), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="toan-bo-phieu-${stamp}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  });
}
