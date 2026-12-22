import { PageHeader } from '@/components/admin/ui';
import { isSuperAdmin, requireAdmin } from '@/server/auth';
import { requireActiveContest } from '@/server/contest';
import { listMyRecentRevokes } from '@/server/services/paper-revoke';
import { listMyRecentPaperVotes, listPaperTargets } from '@/server/services/paper-votes';
import { PaperScanner } from './PaperScanner';

/**
 * Quét phiếu giấy: chọn lớp → quét QR các phiếu trong thùng của lớp đó → mỗi phiếu ghi 1 lượt bầu cho lớp.
 * Chỉ Admin / Super Admin (requireAdmin đưa tài khoản lớp về trang ảnh của lớp).
 */
export default async function PaperScanPage() {
  const user = await requireAdmin();
  const contest = await requireActiveContest();
  const superAdmin = isSuperAdmin(user);
  const [targets, recent, revoked] = await Promise.all([
    listPaperTargets(contest.id),
    listMyRecentPaperVotes(contest.id, user.id),
    // Chế độ "Phiếu hủy" chỉ dành cho Super Admin.
    superAdmin ? listMyRecentRevokes(contest.id, user.id) : Promise.resolve([]),
  ]);
  const totalPaper = targets.reduce((sum, t) => sum + t.paperCount, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quét phiếu giấy"
        description={`Chọn lớp, rồi quét QR các phiếu bỏ trong thùng của lớp đó. Mỗi phiếu được ghi 1 lượt bầu cho lớp đang chọn. Đã ghi ${totalPaper} phiếu giấy.`}
        actions={
          <a
            href="/api/admin/tokens/full-export"
            className="inline-flex min-h-11 items-center rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-50"
            title="Mỗi phiếu đã in một dòng: tình trạng, bầu online, quét ở admin, lớp được tính"
          >
            ⬇ Xuất Excel toàn bộ phiếu
          </a>
        }
      />
      <PaperScanner targets={targets} recent={recent} revoked={revoked} superAdmin={superAdmin} />
    </div>
  );
}
