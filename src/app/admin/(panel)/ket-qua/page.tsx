import { ActionForm, SubmitButton } from '@/components/admin/ActionForm';
import { RichTextEditor } from '@/components/admin/RichTextEditor';
import { Card, PageHeader } from '@/components/admin/ui';
import { MAX_RESULTS_NOTE } from '@/domain/result-stats';
import { isSuperAdmin, requireAdmin } from '@/server/auth';
import { requireActiveContest } from '@/server/contest';
import { getResultsNote, getResultStatsConfig } from '@/server/result-stats';
import { getResults } from '@/server/services/results';
import { updateResultsNote } from './actions';
import { ResultStatsEditor } from './ResultStatsEditor';

export default async function ResultStatsPage() {
  const user = await requireAdmin();
  const contest = await requireActiveContest();
  const [config, results, note] = await Promise.all([
    getResultStatsConfig(contest.id),
    getResults(contest.id),
    getResultsNote(contest.id),
  ]);
  const { issued, used, remaining, validVotes } = results.totals;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trang Kết quả"
        description="Các ô số ở đầu trang /ket-qua và phần ghi chú ngay dưới các ô số. Bảng xếp hạng và báo cáo luôn dùng số thật."
      />

      <Card title="Ghi chú dưới các ô số (vd Điểm Sticker)">
        <ActionForm action={updateResultsNote} className="space-y-4">
          <RichTextEditor
            key={note}
            name="note"
            label="Nội dung"
            hint="Để trống rồi lưu thì trang Kết quả không hiện phần này."
            defaultValue={note}
            maxLength={MAX_RESULTS_NOTE}
            rows={6}
            dark
          />
          <SubmitButton>Lưu ghi chú</SubmitButton>
        </ActionForm>
      </Card>

      {isSuperAdmin(user) ? (
        <ResultStatsEditor key={JSON.stringify(config)} initial={config} totals={{ issued, used, remaining, validVotes }} />
      ) : (
        <Card title="Các ô số">
          <p className="text-sm text-zinc-600">Chỉ Super Admin được chỉnh các ô số trên trang Kết quả.</p>
        </Card>
      )}
    </div>
  );
}
