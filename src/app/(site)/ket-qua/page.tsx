import type { Metadata } from 'next';
import { SectionHeading } from '@/components/site/Decor';
import { LuckyResults } from '@/components/site/LuckyResults';
import { ResultsBoard } from '@/components/site/ResultsBoard';
import { getSiteSettings, requireActiveContest } from '@/server/contest';
import { getResultsNote } from '@/server/result-stats';
import { getPublicLuckyResults } from '@/server/services/lucky-draw';
import { getResults } from '@/server/services/results';

export const metadata: Metadata = { title: 'Kết quả bình chọn' };

export default async function ResultsPage() {
  const contest = await requireActiveContest();
  const [settings, results, lucky, note] = await Promise.all([
    getSiteSettings(contest.id),
    getResults(contest.id),
    getPublicLuckyResults(contest.id, 'results'),
    getResultsNote(contest.id),
  ]);

  return (
    <section className="bg-museum min-h-screen pt-32 pb-24">
      <div className="mx-auto max-w-4xl px-4 sm:px-6">
        <SectionHeading eyebrow="Bình chọn" title="Kết quả & Bảng xếp hạng" />
        <div className="mt-14">
          <h3 className="mb-6 text-center font-serif text-2xl text-gold-light">Top {settings.rankingTopN} hang đá được yêu thích</h3>
          <ResultsBoard initial={results} topN={settings.rankingTopN} note={note} />
        </div>
      </div>
      {/* Rộng hơn phần xếp hạng: 4 thẻ số / hàng mà số vẫn to (theo yêu cầu người dùng). */}
      <div className="mx-auto max-w-[90rem] px-4 sm:px-6">
        <LuckyResults initial={lucky} />
      </div>
    </section>
  );
}
