import { Card, PageHeader } from '@/components/admin/ui';
import { isSuperAdmin, requireAdmin } from '@/server/auth';
import { requireActiveContest } from '@/server/contest';
import { getResultStatsConfig } from '@/server/result-stats';
import { getResults } from '@/server/services/results';
import { ResultStatsEditor } from './ResultStatsEditor';

export default async function ResultStatsPage() {
  const user = await requireAdmin();
  const contest = await requireActiveContest();
  const [config, results] = await Promise.all([getResultStatsConfig(contest.id), getResults(contest.id)]);
  const { issued, used, remaining, validVotes } = results.totals;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ô số trang Kết quả"
        description="Các ô số ở đầu trang /ket-qua (Tổng số phiếu, Phiếu đã dùng…). Đổi tiêu đề, tự điền số, thêm / ẩn / xếp lại ô. Để trống số thì lấy số tự động như hiện tại. Bảng xếp hạng và báo cáo luôn dùng số thật."
      />
      {isSuperAdmin(user) ? (
        <ResultStatsEditor key={JSON.stringify(config)} initial={config} totals={{ issued, used, remaining, validVotes }} />
      ) : (
        <Card>
          <p className="text-sm text-zinc-600">Chỉ Super Admin được chỉnh các ô số trên trang Kết quả.</p>
        </Card>
      )}
    </div>
  );
}
